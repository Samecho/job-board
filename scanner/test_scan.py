import json
import hashlib
import tempfile
from datetime import datetime, timezone, timedelta
from pathlib import Path
import unittest
from unittest.mock import patch

from boards import Incomplete, Job, paged, shopify, amazon, jibe, workday, workable, greenhouse, walmart_detail
from boards import workday_campus_map, site, confirm_openevidence_empty, sap_pages, ashby, dwave_api
from careers import nasa, cds, mathworks
from education import education_tags
from scan import ROOT, STUDENT, catalog, scan_board, retry_failures, bulk_workday
from mirrors import verify, fresh, SOURCES, workday_rows, wait_for_workday_manifest
from snapshot import build, check

DAY = '2026-12-15'
COMPANY = {'1': {'name': 'Example', 'career_url': 'https://example.org', 'tier': 'A'}}
SOURCE = {'1': {'boards': ['gh:ca', 'gh:us']}}
ROW = {'id': '8170944', 'title': 'Software Engineer Intern', 'location': 'Toronto',
       'url': 'https://example.org/job/8170944', 'application_email': 'never import this'}


class ScannerTests(unittest.TestCase):
    def test_workday_rotation_waits_for_matching_manifest(self):
        with patch('mirrors.requests.head') as head, patch('mirrors.manifest') as manifest, \
                patch('mirrors.time.sleep') as sleep:
            response = head.return_value.__enter__.return_value
            response.status_code = 200
            response.headers = {'Content-Length': '22'}
            manifest.side_effect = [{'by_ats': {'workday': {'parquet_size_bytes': n}}} for n in (21, 22)]
            wait_for_workday_manifest()
            sleep.assert_called_once_with(180)
            manifest.cache_clear.assert_called_once()
            manifest.side_effect = None
            manifest.return_value = {'by_ats': {'workday': {'parquet_size_bytes': 21}}}
            with self.assertRaisesRegex(ValueError, 'out of sync'):
                wait_for_workday_manifest()

    def test_mathworks_requires_global_filter_and_distinct_ids(self):
        page = '''<select class="loc_filter"><option selected value="0">All Locations</option></select>
                  <a id="remove_job_facet_1755"><span class="refine_category_count">2</span>Internships</a>
                  <div class="search_result_desc"><div class="search_title">
                  <a href="/company/jobs/opportunities/123-intern">Intern</a></div></div>'''
        rows = mathworks(lambda url, **kw: page.replace('123', '456') if '&page=2' in url else page, 'internships')
        self.assertEqual([row.id for row in rows], ['123', '456'])
        for bad in (page, page.replace('value="0"', 'value="US"')):
            with self.assertRaises(Incomplete):
                mathworks(lambda url, **kw: bad, 'internships')

    def test_sap_recovers_only_exact_totals(self):
        jobs = [Job(str(i), 'Intern', '', ROW['url']) for i in range(51)]
        def fetch(offset, size):
            if size == 50 and offset:
                return 51, jobs[:1]
            return 51, jobs[offset:offset+size]
        self.assertEqual(sap_pages(fetch), jobs)
        with self.assertRaises(Incomplete):
            sap_pages(lambda offset, size: (51, jobs[:size]))
        with self.assertRaises(Incomplete):
            sap_pages(lambda offset, size: (51 if not offset else 52, jobs[:size]))

    def test_cse_checks_rendered_total(self):
        html = 'Showing 1 to 10 of 13 entries'
        jobs = [Job(str(i), 'Student', '', ROW['url']) for i in range(13)]
        with patch('careers.rendered', return_value=jobs) as render:
            self.assertEqual(cds(lambda *a, **kw: html, 'cse'), jobs)
            render.return_value = jobs[:10]
            with self.assertRaises(Incomplete):
                cds(lambda *a, **kw: html, 'cse')

    def test_character_empty_requires_matching_public_board(self):
        board = {'organization': {'name': 'Character.AI'}, 'jobBoard': {'jobPostings': []}}
        def get(url, html=False):
            return 'window.__appData = ' + json.dumps(board) + ';' if html else {'jobs': [], 'apiVersion': '1'}
        self.assertEqual(ashby(get, 'character'), [])
        board['jobBoard']['jobPostings'].append({})
        with self.assertRaises(ValueError):
            ashby(get, 'character')

    def test_dwave_merges_locations_not_jobs(self):
        rows = [dict(uuid='a', name='Intern', workLocation={'label': city},
                     url='https://ats.rippling.com/d-wave-quantum/jobs/a') for city in ['Burnaby', 'Remote']]
        self.assertEqual([j.location for j in dwave_api(lambda url: rows)], ['Burnaby / Remote'])
        rows[0]['url'] = ROW['url']
        with self.assertRaises(ValueError):
            dwave_api(lambda url: rows)

    def test_degree_labels_distinguish_titles_and_all_supported_levels(self):
        for title in ['Student Researcher, BS/MS', 'Data Co-op (B.Sc. / M.Sc.)',
                      'Undergraduate or Master’s Internship', 'Stage au baccalauréat ou à la maîtrise']:
            self.assertEqual(education_tags(title), {'degrees': ['bachelor', 'master'], 'degreeSource': 'title'})
        self.assertEqual(education_tags('Ph.D. Research Intern', 'Students pursuing a Bachelor of Science.'),
                         {'degrees': ['phd'], 'degreeSource': 'title'})
        for title in ['Scrum Master Intern', 'Master Data Intern', 'IT Intern - MS Office',
                      'Graduate Intern', 'Postdoctoral Fellow', 'Data Scientist Intern']:
            self.assertEqual(education_tags(title), {})

    def test_cs_major_does_not_imply_an_undergraduate_level(self):
        title = 'Product Management Intern'
        self.assertEqual(education_tags(title, 'Pursuing a degree in Computer Science.'), {'csMajor': True})
        self.assertEqual(education_tags(title, 'You will work with our software engineering team.'), {})
        self.assertEqual(education_tags(title, 'Preferred qualifications: Bachelor of Science in Computer Science.'), {})

    def test_degree_hints_are_not_preferences_skills_or_prior_degrees(self):
        def tags(description):
            return education_tags('Engineering Intern', description).get('degrees', [])
        self.assertEqual(tags('Pursuing a BS, MS or PhD in CS.'), ['bachelor', 'master', 'phd'])
        self.assertEqual(tags('Completed a bachelor’s degree and currently pursuing a Master’s.'), ['master'])
        self.assertEqual(tags('Pursuing a Bachelor of Science; Master’s degree preferred'), ['bachelor'])
        self.assertEqual(tags('Enrolled in a PhD program.\nPreferred Qualifications\nMaster’s degree'), ['phd'])
        self.assertEqual(tags('Must be a student. Master’s degree preferred.'), [])
        self.assertEqual(tags('Currently pursuing a degree in Computer Science. Knowledge of MS Office.'), [])
        self.assertEqual(tags('Students will work alongside PhD researchers.'), [])

    def test_public_snapshot_contains_degree_tags_not_job_description(self):
        data = {'meta': {'total': 1}, 'jobs': [{'id': 'id', 'title': 'SWE Intern',
            'location': {'name': 'CA'}, 'absolute_url': ROW['url'],
            'content': '&lt;p&gt;Currently enrolled in a Bachelor’s or Master’s program in Computer Science&lt;/p&gt;'}]}
        jobs = greenhouse(lambda *a, **k: data, 'example')
        with patch('scan.read_board', return_value=jobs):
            result = scan_board('gh:ca')
        self.assertNotIn('description', result['jobs'][0])
        snapshot = build(COMPANY, SOURCE, {'gh:ca': result}, {}, DAY)
        self.assertEqual(snapshot['jobs'][0]['degrees'], ['bachelor', 'master'])
        self.assertEqual(snapshot['jobs'][0]['degreeSource'], 'description')
        self.assertTrue(snapshot['jobs'][0]['csMajor'])
        self.assertNotIn('enrolled', json.dumps(snapshot))

    def test_ashby_empty_requires_fresh_independent_evidence(self):
        now = datetime.now(timezone.utc)
        date = now.strftime('%b %d, %Y')
        page = ("OpenEvidence has no open roles on its career site right now. "
                "Read from OpenEvidence's own career site · last checked " + date)
        with patch('mirrors.empty_ashby_tenant', return_value=now.isoformat()):
            self.assertTrue(confirm_openevidence_empty(lambda *a, **k: page))
            updated = page.replace('own career site', 'careers site on Ashby')
            self.assertTrue(confirm_openevidence_empty(lambda *a, **k: updated))
            for bad in [page.replace(date, 'Jan 01, 2001'), page.replace('no open roles', 'new roles')]:
                with self.assertRaises(ValueError):
                    confirm_openevidence_empty(lambda *a, **k: bad)
        with patch('scan.read_board', return_value=[]), patch('scan.confirm_openevidence_empty',
                                                             side_effect=ValueError('tenant not checked')):
            self.assertFalse(scan_board('ashby:openevidence')['confirmedEmpty'])

    def test_pathways_checks_each_announcement_and_confirms_closed_intake(self):
        base = 'https://www.nasa.gov/careers/pathways/'
        job = 'https://www.usajobs.gov/job/123'
        header = '<main><h1>Student Trainee</h1>National Aeronautics and Space Administration '
        pages = {base: '<main>Available positions will be posted in spring</main>',
                 base + 'pathways-opportunities/': '<main>Pathways Opportunities' +
                     f'<a href="{job}">Apply here</a>' * 2 + '</main>',
                 job: header + 'This job announcement has closed</main>'}
        calls = []
        def get(url, html):
            calls.append(url)
            return pages[url]
        self.assertEqual(nasa(get, 'pathways'), [])
        self.assertEqual(calls.count(job), 1)
        pages[base] = '<main>See new announcements</main>'
        with self.assertRaises(ValueError):
            nasa(get, 'pathways')
        pages[job] = header + 'Pending</main>'
        with self.assertRaises(Incomplete):
            nasa(get, 'pathways')
        pages[job] = header + 'Accepting applications</main>'
        self.assertEqual(nasa(get, 'pathways')[0].id, '123')

    def test_workday_mirror_requires_exact_site_and_freshness(self):
        board = 'wd:example.wd5/External'
        now = datetime.now(timezone.utc).isoformat()
        old = (datetime.now(timezone.utc) - timedelta(days=2)).isoformat()
        url = 'https://example.wd5.myworkdayjobs.com/external/job/CA/Intern_REQ1'
        good = ('SWE Intern', 'CA', url, now, False, 'Pursuing an undergraduate degree')
        rows, stamp = workday_rows(board, [good, good])
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0].id, 'REQ1')
        self.assertIn('/en-US/External/', rows[0].url)
        for bad in [url.replace('example', 'other'), url.replace('external', 'external2')]:
            with self.assertRaises(ValueError):
                workday_rows(board, [good, ('Intern', '', bad, now, False, None)])
        for invalid in [[], [(*good[:3], now, True, None)], [good, (*good[:3], old, False, None)]]:
            with self.assertRaises(ValueError):
                workday_rows(board, invalid)
        with patch('mirrors.workday_batch', return_value={board: (rows, stamp)}):
            used = bulk_workday([board, 'wd:second.wd5/Another', 'wd:unaffected.wd12/Direct'])
        self.assertEqual(list(used), [board])
        self.assertEqual(used[board]['jobs'][0]['id'], 'REQ1')
        self.assertEqual(used[board]['jobs'][0]['degrees'], ['bachelor'])
        self.assertEqual(used[board]['mirrorAsOf'], now)

    def test_small_campus_sitemap_rejects_truncation(self):
        key = 'cadence.wd1/University_Talent_Intern'
        item = '<url><loc>https://cadence.wd1.myworkdayjobs.com/University_Talent_Intern/job/CA/Intern_A</loc></url>'
        def read(n):
            xml = '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + item * n + '</urlset>'
            return workday_campus_map(lambda *a, **kw: xml, key)
        self.assertEqual(read(1)[0].id, 'A')
        for n in [0, 100]:
            with self.assertRaises(ValueError):
                read(n)

    def test_terminal_keeps_internal_roles_only(self):
        props = {'allJobsData': {'job': [{'id': 2}, {'id': 3}]}, 'marketingJobs': {'allJobs': [
            {'id': 2, 'title': 'Partner'}, {'id': 3, 'title': 'Terminal - Internal Roles', 'subtitle': 'SWE Intern'}]}}
        html = ('Showing All Jobs 2 results<script id="__NEXT_DATA__">' +
                json.dumps({'props': {'pageProps': props}}) + '</script>' +
                '<a href="/engineers/job-openings/fsd/terminal-internal-roles/3/swe"></a>')
        self.assertEqual(site(lambda *a, **kw: html, 'terminal')[0].id, '3')
        with self.assertRaises(ValueError):
            site(lambda *a, **kw: html.replace('2 results', '3 results'), 'terminal')

    def test_catalog(self):
        companies = catalog()
        sources = json.loads((ROOT / 'sources.json').read_text(encoding='utf-8'))
        for cid, c in companies.items():
            self.assertEqual(c['name'], sources[cid]['name'])
            entry = sources[cid]
            if entry.get('via'):
                self.assertTrue(entry['evidence'].startswith('https://'))
                self.assertTrue(entry['match'])
            for board in entry['boards']:
                if board.startswith('mirror:'):
                    self.assertIn(board.split(':')[1], SOURCES)
        self.assertGreaterEqual(len(companies), 439)
        self.assertFalse(any(c['tier'] == 'B' for c in companies.values()))

    def test_internship_titles(self):
        for name in ['Summer 2027 Software Engineer Intern', 'Fall Co-op', 'Data Scientist Internship']:
            self.assertRegex(name, STUDENT)
        for name in ['International Growth', 'Internal Tools Engineer', 'Senior Stage Manager']:
            self.assertNotRegex(name, STUDENT)

    def test_duplicate_page_does_not_pass(self):
        j = Job('1', 'Intern', 'Canada', 'https://example.org/job')
        for page2 in [(2, [j]), (2, []), (3, [j])]:
            with self.assertRaises(Incomplete) as ctx:
                paged(lambda i, size: (2, [j]) if not i else page2, 1)
            self.assertEqual(ctx.exception.rows, [j])

    def test_validation(self):
        with self.assertRaises(ValueError):
            Job('1', 'Intern', '', 'javascript:alert(1)')
        with self.assertRaises(Incomplete):
            amazon(lambda *a, **k: {'hits': 10000, 'jobs': []}, 'intern')

    def test_shopify_includes_hidden_roles(self):
        roles = [{'id': '1', 'title': 'Intern', 'location': 'CA', 'href': '/careers/intern'}]
        state = {'h': {'a': {'exportName': 'RoleBrowser', 'props': {'roles': roles}}}}
        html = '<div>1 roles</div><script>' + json.dumps(state) + '</script>'
        self.assertEqual(len(shopify(lambda *a, **k: html, 'all')), 1)
        with self.assertRaises(Incomplete):
            shopify(lambda *a, **k: html.replace('1 roles', '2 roles'), 'all')

    def test_amd_uses_page_not_offset(self):
        def get(url, params):
            start = (params['page'] - 1) * 100
            return {'totalCount': 102, 'jobs': [{'data': {'slug': str(i), 'title': 'Intern',
                    'full_location': 'BC'}} for i in range(start, min(start + 100, 102))]}
        self.assertEqual(len(jibe(get, 'amd')), 102)

    def test_workday_cap(self):
        def get(url, body):
            if not body['appliedFacets']:
                return {'total': 2000, 'facets': [{'facetParameter': 'workerSubType', 'values': [
                    {'descriptor': 'Intern (Fixed Term)', 'id': 'student', 'count': 1}]}]}
            self.assertEqual(body['appliedFacets'], {'workerSubType': ['student']})
            return {'total': 1, 'jobPostings': [{'title': 'Intern', 'externalPath': '/job/role_123'}]}
        self.assertEqual(workday(get, 'test.wd1/External')[0].id, '123')

    def test_partial_and_stale(self):
        ok = {'count': 40, 'error': None, 'jobs': [ROW]}
        empty = {'count': 8, 'error': None, 'jobs': []}
        failed = {'count': 0, 'error': 'HTTP 403', 'jobs': []}
        results = {'gh:ca': ok, 'gh:us': empty}
        first = build(COMPANY, SOURCE, results, {}, DAY)
        self.assertNotIn('application_email', json.dumps(first))
        self.assertEqual(first['stats']['complete'], 1)
        results['gh:ca'] = failed
        rerun = build(COMPANY, SOURCE, results, first, DAY)
        self.assertEqual(rerun['stats']['current'], 0)
        self.assertTrue(rerun['jobs'][0]['retained'])
        missing = build(COMPANY, SOURCE, results, first, '2026-12-16')
        self.assertEqual(missing['stats']['missing'], 1)
        self.assertEqual(missing['jobs'][0]['lastSeen'], DAY)
        results['gh:ca'] = empty
        once = build(COMPANY, SOURCE, results, missing, '2026-12-17')
        again = build(COMPANY, SOURCE, results, once, '2026-12-17')
        self.assertEqual(again['jobs'][0]['absences'], 1)
        self.assertEqual(build(COMPANY, SOURCE, results, again, '2026-12-18')['jobs'], [])

    def test_not_checked_never_passes(self):
        for results in ({}, {'gh:ca': {'count': 0, 'error': None, 'jobs': []}}):
            self.assertEqual(build(COMPANY, SOURCE, results, {}, DAY)['stats']['complete'], 0)
        with patch('scan.read_board', side_effect=Incomplete('unavailable')):
            self.assertTrue(scan_board('gh:ca')['error'])

    def test_threshold(self):
        stats = dict(companies=439, current=10, priorityMissing=[], missing=10)
        data = dict(version=1, stats=stats, generatedAt=DAY)
        self.assertTrue(check(data, DAY))
        self.assertFalse(check(data, '2026-12-16'))
        stats['missing'] = 11
        self.assertFalse(check(data, DAY))
        stats.update(missing=1, priorityMissing=['Microsoft'])
        self.assertFalse(check(data, DAY))

    def test_mirror_integrity(self):
        with tempfile.TemporaryDirectory() as root:
            path = Path(root) / 'fixture'
            path.write_bytes(b'abc')
            meta = {'parquet_size_bytes': 3, 'parquet_sha256': hashlib.sha256(b'abc').hexdigest()}
            verify(path, meta)
            path.write_bytes(b'abd')
            with self.assertRaises(ValueError):
                verify(path, meta)
        for hours in [-40, 1]:
            with self.assertRaises(ValueError):
                fresh((datetime.now(timezone.utc) + timedelta(hours=hours)).isoformat())

    def test_rate_limit_backup(self):
        board = 'eightfold:microsoft'
        results = {board: dict(count=0, jobs=[], error='HTTP 429', retryAt=float('inf'))}
        with patch('scan.time.sleep'), patch('scan.collect', return_value={}) as retry, \
                patch('scan.scan_board', return_value=dict(source='mirror:microsoft', count=8, jobs=[],
                                                           mirrorAsOf=DAY, error=None)):
            retry_failures(results, 2)
        retry.assert_called_once_with([], 2)
        self.assertEqual(results[board]['fallbackReason'], 'HTTP 429')
        self.assertEqual(results[board]['fallbackFor'], board)
        self.assertEqual(results[board]['mirrorAsOf'], DAY)

    def test_dwave_blocked_feed_falls_back_to_verified_tenant(self):
        results = {'site:dwave': dict(count=0, jobs=[], error='HTTP 403')}
        with patch('scan.scan_board', return_value=dict(source='mirror:dwave', count=23, jobs=[],
                                                        mirrorAsOf=DAY, error=None)) as fallback:
            retry_failures(results, 2)
        fallback.assert_called_once_with('mirror:dwave')
        self.assertEqual(results['site:dwave']['fallbackReason'], 'HTTP 403')

    def test_qualcomm_backup_needs_verified_nonempty_rows(self):
        board = 'eightfold:qualcomm'
        original = dict(count=0, jobs=[], error='HTTP 429', retryAt=float('inf'))
        with patch('scan.time.sleep'), patch('scan.collect', return_value={}):
            for count, stamp in [(0, DAY), (1, None), (1, DAY)]:
                results = {board: original.copy()}
                with patch('scan.scan_board', return_value=dict(source='mirror:qualcomm', count=count, jobs=[],
                                                               mirrorAsOf=stamp, error=None)) as fallback:
                    retry_failures(results, 2)
                fallback.assert_called_once_with('mirror:qualcomm')
                self.assertEqual(results[board].get('fallbackFor'), board if count and stamp else None)

    def test_shared_employer_no_duplicate_or_unrelated_roles(self):
        companies = {**COMPANY, '2': dict(COMPANY['1'], name='Lab')}
        sources = {'1': {'boards': ['a']}, '2': {'boards': ['a'], 'via': 'Example', 'match': 'Lab'}}
        rows = [ROW, dict(ROW, title='Lab Intern', id='2', url='https://example.org/job/2')]
        results = {'a': dict(count=2, error=None, jobs=rows)}
        data = build(companies, sources, results, {}, DAY)
        self.assertEqual(data['stats']['current'], 2)
        self.assertEqual(data['stats']['shared'], 1)
        self.assertEqual([j['id'] for j in data['jobs'] if '2' in j.get('alsoFor', [])], ['2'])
        results['a']['error'] = 'partial'
        self.assertEqual(build(companies, sources, results, {}, DAY)['stats']['missing'], 2)

    def test_rbc_cross_portal_deduplication(self):
        jobs = [dict(ROW, title='Borealis Developer Intern', id='R-123-2'),
                dict(ROW, title='Borealis Developer Intern', id='R-123', url='https://example.org/other'), ROW]
        data = build({'245': COMPANY['1']}, {'245': {'boards': ['phenom:borealis']}},
                     {'phenom:borealis': dict(count=3, error=None, jobs=jobs)}, {}, DAY)
        self.assertEqual([j['id'] for j in data['jobs']], ['R-123'])

    def test_empty_campus_board_requires_corroboration(self):
        def get(url, **kwargs):
            if kwargs.get('html'):
                return 'There are no current openings.'
            return {'name': 'Klaviyo Campus', 'jobs': [], 'meta': {'total': 0}}
        self.assertEqual(greenhouse(get, 'klaviyocampus'), [])
        with self.assertRaises(ValueError):
            greenhouse(get, 'wikimediainternship')

    def test_successor_under_review_is_not_coverage(self):
        src = {'1': dict(boards=['a'], via='Parent', match='Lab', review='not confirmed')}
        data = build(COMPANY, src, {'a': dict(count=8, error=None, jobs=[ROW])}, {}, DAY)
        self.assertEqual(data['stats']['missing'], 1)
        self.assertEqual(data['stats']['current'], 0)

    def test_walmart_detail_must_match_the_advertised_id(self):
        def get(url, **kwargs):
            return ('<h1 data-testid="JobDetailsRoleSection-jobtitle">Summer Intern</h1>'
                    '<div data-testid="JobDetailsRoleSection-jobId">R-123</div>')
        self.assertEqual(walmart_detail(get, {'bulletFields': ['R-123']}).id, 'R-123')
        with self.assertRaises(ValueError):
            walmart_detail(get, {'bulletFields': ['R-124']})

    def test_workable_locations_are_merged_only_for_the_same_role(self):
        row = dict(shortcode='a', title='Intern', city='Toronto', url='https://example.org/job')
        get = lambda *args: {'jobs': [row, dict(row, city='Montreal')]}
        self.assertEqual(workable(get, 'example')[0].location, 'Toronto / Montreal')
        with self.assertRaises(Incomplete):
            workable(lambda *args: {'jobs': [row, dict(row, title='Other')]}, 'example')
