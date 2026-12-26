"""Read public job lists only. Never submit an application or carry browser state."""
import json
import re
import threading
from datetime import datetime, timezone
from urllib.parse import unquote, urljoin, urlsplit
from xml.etree import ElementTree

from bs4 import BeautifulSoup
from common import Client, Incomplete, Job, paged, unique
from careers import ADAPTERS as CAREERS


def greenhouse(get, key):
    base = f'https://boards-api.greenhouse.io/v1/boards/{key}'
    data = get(base + '/jobs', params={'content': 'true'})
    if not data['jobs'] and key in EMPTY_CAMPUS:
        doc = BeautifulSoup(get(f'https://job-boards.greenhouse.io/{key}', html=True), 'html.parser')
        if (get(base)['name'] != EMPTY_CAMPUS[key] or data['meta']['total'] != 0
                or 'There are no current openings.' not in doc.get_text(' ', strip=True)):
            raise ValueError('unconfirmed board status')
    return unique([Job(str(j['id']), j['title'], j['location']['name'],
                       re.sub('^http://', 'https://', j['absolute_url']), description=j.get('content'),
                       posted=j.get('first_published'))
                   for j in data['jobs']], data['meta']['total'])


EMPTY_CAMPUS = {'wikimediainternship': 'Wikimedia Foundation Internship Program',
                'klaviyocampus': 'Klaviyo Campus', 'augmentcomputing': 'Augment Code'}


def spacexsi(get, key):
    data = get('https://boards-api.greenhouse.io/v1/boards/spacex/jobs')
    if data['meta']['total'] != len(data['jobs']):
        raise ValueError('incomplete SpaceX directory')
    return unique([Job(str(j['id']), j['title'], j['location']['name'], j['absolute_url'])
                   for j in data['jobs'] if any(v['name'] == 'Program' and 'SpaceXSI' in (v['value'] or [])
                                                for v in j['metadata'])])


def ashby(get, key):
    if key == 'superhuman':
        key = 'superhuman%20platform%20inc'
    data = get(f'https://api.ashbyhq.com/posting-api/job-board/{key}')
    if key == 'character' and not data['jobs']:
        html = get('https://jobs.ashbyhq.com/character', html=True)
        state = json.JSONDecoder().raw_decode(html.split('window.__appData = ', 1)[1])[0]
        if (data.get('apiVersion') != '1' or data['jobs'] != []
                or state['organization']['name'] != 'Character.AI'
                or state['jobBoard']['jobPostings'] != []):
            raise ValueError('unconfirmed Character.AI board')
    if key == 'openevidence' and not any(j.get('isListed', True) for j in data['jobs']):
        if data['jobs'] != [] or data.get('apiVersion') != '1':
            raise ValueError('unconfirmed OpenEvidence response')
    return unique([Job(j['id'], j['title'], ' / '.join(dict.fromkeys(
        [j.get('location') or ''] + [s['location'] for s in j.get('secondaryLocations') or []])),
        j['jobUrl'], description=j.get('descriptionPlain'), posted=j.get('publishedAt'))
        for j in data['jobs'] if j.get('isListed', True)])


def confirm_openevidence_empty(get):
    import mirrors
    checked = mirrors.empty_ashby_tenant('openevidence', 'OpenEvidence')
    doc = BeautifulSoup(get('https://freshroles.io/companies/openevidence', html=True), 'html.parser')
    text = doc.get_text(' ', strip=True)
    match = re.search(r"OpenEvidence's (?:own career site|careers site on Ashby)"
                      r"\s+·\s+last checked ([A-Z][a-z]{2} \d{1,2}, \d{4})", text)
    if 'OpenEvidence has no open roles on its career site right now.' not in text or not match:
        raise ValueError('no independent confirmation for OpenEvidence')
    day = datetime.strptime(match[1], '%b %d, %Y').replace(tzinfo=timezone.utc)
    mirrors.fresh(day.isoformat())
    return min(checked, day.isoformat())


def lever(get, key, eu=False):
    host = 'api.eu.lever.co' if eu else 'api.lever.co'
    data = get(f'https://{host}/v0/postings/{key}', params={'mode': 'json'})
    if not isinstance(data, list):
        raise ValueError('invalid list')
    if key == 'spotify' and not data:
        page = get('https://jobs.lever.co/spotify', html=True)
        current = get('https://api.lifeatspotify.com/wp-json/animal/v1/job/search')
        if 'No job postings currently open' not in page or current['result'] != []:
            raise ValueError('Spotify directories disagree')
    jobs = []
    for j in data:
        locations = j['categories'].get('allLocations') or [j['categories'].get('location') or '']
        sections = [j.get('descriptionPlain') or '']
        for block in j.get('lists') or []:
            sections.extend([block.get('text') or '', block.get('content') or ''])
        sections.append(j.get('additionalPlain') or '')
        jobs.append(Job(j['id'], j['text'], ' / '.join(locations), j['hostedUrl'],
                        description='\n'.join(sections)))
    return unique(jobs)


def walmart_detail(get, listing):
    uid, = listing['bulletFields']
    if not re.fullmatch(r'R-\d+', uid):
        raise ValueError('invalid Walmart requisition')
    url = 'https://careers.walmart.com/us/en/jobs/' + uid
    doc = BeautifulSoup(get(url, html=True), 'html.parser')
    marker = doc.select_one('[data-testid="JobDetailsRoleSection-jobId"]')
    title = doc.select_one('h1[data-testid="JobDetailsRoleSection-jobtitle"]')
    if not marker or marker.get_text(strip=True) != uid or not title:
        raise ValueError('Walmart listing not confirmed')
    card = doc.select_one(f'[data-testid="JobRoleTitleCard-{uid}"]')
    parts = list(card.stripped_strings) if card else []
    return Job(uid, title.get_text(strip=True), parts[1] if len(parts) > 2 else '', url)


def workday_campus_map(get, key):
    # Only for small campus-specific sites. General Workday maps silently cap at 100.
    if key != 'cadence.wd1/University_Talent_Intern':
        raise ValueError('unsupported campus map')
    base = 'https://cadence.wd1.myworkdayjobs.com/University_Talent_Intern/'
    text = get(base + 'siteMap.xml', html=True)
    if '<!DOCTYPE' in text or '<!ENTITY' in text:
        raise ValueError('unexpected sitemap declaration')
    root = ElementTree.fromstring(text)
    ns = '{http://www.sitemaps.org/schemas/sitemap/0.9}'
    if root.tag != ns + 'urlset' or not 0 < len(root) < 100:
        raise ValueError('empty or capped campus sitemap')
    jobs = []
    for row in root:
        url = row.findtext(ns + 'loc', '')
        if not url.startswith(base + 'job/'):
            raise ValueError('unexpected campus domain')
        location, role = url[len(base + 'job/'):].split('/')
        title, uid = role.rsplit('_', 1)
        jobs.append(Job(uid, unquote(title).replace('-', ' ').strip(),
                        unquote(location).replace('-', ' '), url))
    return unique(jobs, len(root))


def workday(get, key):
    host, site = key.split('/')
    tenant = host.split('.')[0]
    base = f'https://{host}.myworkdayjobs.com'
    facets = {}
    def page(offset, size):
        data = get(f'{base}/wday/cxs/{tenant}/{site}/jobs',
                   body=dict(limit=size, offset=offset, searchText='', appliedFacets=facets))
        # Large catalogs can cap at 2,000 or return redacted rows with no job link.
        # Use the broadest explicit campus category for affected sites, never a guessed facet ID.
        if offset == 0 and not facets and (data['total'] >= 2000 or tenant in {
                'altera', 'hpe', 'paloaltonetworks', 'paypal', 'intel', 'cisco', 'salesforce',
                'ebay', 'blueorigin', 'analogdevices', 'arcticwolf'}):
            options = {}
            for f in data.get('facets', []):
                if f.get('facetParameter') in ('workerSubType', 'jobFamilyGroup', 'jobFamily'):
                    matches = [v for v in f['values'] if re.search(
                        r'\bintern(ship)?s?\b|co-?op|student', v['descriptor'], re.I)]
                    if matches:
                        options[f['facetParameter']] = matches
            if options:
                name = max(options, key=lambda k: sum(v['count'] for v in options[k]))
                facets[name] = [v['id'] for v in options[name]]
                return page(offset, size)
        visible = [Job(j['externalPath'].rsplit('_', 1)[-1], j['title'],
            j.get('locationsText', ''), f"{base}/en-US/{site}{j['externalPath']}")
            for j in data['jobPostings'] if j.get('externalPath')]
        if len(visible) != len(data['jobPostings']):
            if tenant != 'walmart':
                raise Incomplete('listing withheld title or link', visible)
            try:
                for row in data['jobPostings']:
                    if not row.get('externalPath'):
                        visible.append(walmart_detail(get, row))
            except Exception as exc:
                raise Incomplete('unconfirmed Walmart posting', visible) from exc
        return data.get('total'), visible
    rows = paged(page, 20)
    if len(rows) == 2000:
        raise Incomplete('possible Workday result cap', rows)
    return rows


def smart(get, key):
    def page(offset, size):
        data = get(f'https://api.smartrecruiters.com/v1/companies/{key}/postings',
                   params={'limit': size, 'offset': offset})
        return data['totalFound'], [Job(j['id'], j['name'], ', '.join(filter(None,
            [j['location'].get(f) for f in ('city', 'region', 'country')])),
            f"https://jobs.smartrecruiters.com/{key}/{j['id']}") for j in data['content']]
    return paged(page, 100)


def workable(get, key):
    data = get(f'https://apply.workable.com/api/v1/widget/accounts/{key}')
    groups = {}
    for j in data['jobs']:
        ident = j['shortcode'], j['title'], j['url']
        locations = groups.setdefault(ident, {})
        place = ', '.join(filter(None, [j.get('city'), j.get('state'), j.get('country')]))
        if place:
            locations[place] = None
    return unique([Job(uid, title, ' / '.join(locations), url)
                   for (uid, title, url), locations in groups.items()])


def amazon(get, key):
    base = 'https://www.amazon.jobs'
    def page(offset, size):
        data = get(base + '/en/search.json', params={'offset': offset, 'result_limit': size,
                                                      'is_intern[]': 1})
        if data.get('error') or data['hits'] >= 10000:
            raise ValueError('internship filter or result cap')
        return data['hits'], [Job(str(j['id_icims']), j['title'].strip(), j['location'],
                                  base + j['job_path'], posted=j.get('posted_date'),
                                  description='\n'.join([j.get('description') or '', 'Basic qualifications',
                                                         j.get('basic_qualifications') or '', 'Preferred qualifications',
                                                         j.get('preferred_qualifications') or '']))
                              for j in data['jobs']]
    return paged(page, 100)


def jibe(get, key):
    domain = {'amd': 'careers.amd.com', 'github': 'www.github.careers',
              'booking': 'jobs.booking.com', 'rivian': 'careers.rivian.com',
              'sig': 'careers.sig.com', 'ice': 'ice.jibeapply.com',
              'docusign': 'careers.docusign.com'}[key]
    base = 'https://' + domain
    path = '/booking/jobs/' if key == 'booking' else '/jobs/'
    def page(offset, size):
        params = {'limit': size, 'page': offset // size + 1}
        if key == 'rivian':
            params['keywords'] = 'intern'
        data = get(base + '/api/jobs', params=params)
        return data['totalCount'], [Job(j['slug'], j['title'], j['full_location'],
            base + path + j['slug'], description='\n'.join([j.get('description') or '', j.get('qualifications') or '']))
            for j in (row['data'] for row in data['jobs'])]
    return paged(page, 100)


def eightfold(get, key):
    base = {'microsoft': 'https://apply.careers.microsoft.com',
            'qualcomm': 'https://careers.qualcomm.com',
            'autodesk': 'https://autodesk.eightfold.ai',
            'ericsson': 'https://jobs.ericsson.com',
            'netflix': 'https://explore.jobs.netflix.net',
            'infineon': 'https://infineon.eightfold.ai'}[key]
    def page(offset, size):
        if key == 'netflix':
            data = get(base + '/api/apply/v2/jobs', params={'domain': 'netflix.com',
                                                             'query': 'intern', 'start': offset})
            return data['count'], [Job(str(j['display_job_id']), j['name'], ' / '.join(j['locations']),
                                       j['canonicalPositionUrl']) for j in data['positions']]
        data = get(base + '/api/pcsx/search', params={'domain': key + '.com',
                                                      'query': 'intern', 'start': offset})['data']
        return data['count'], [Job(str(j['displayJobId']), j['name'], ' / '.join(j['locations']),
            base + j['positionUrl'], description=j.get('description')) for j in data['positions']]
    return paged(page, 10)


def atlassian(get, key):
    return unique([Job(str(j['id']), j['title'], ' / '.join(j['locations']),
                       j['portalJobPost']['portalUrl'])
                   for j in get('https://www.atlassian.com/endpoint/careers/listings')])


def shopify(get, key):
    base = 'https://www.shopify.com'
    doc = BeautifulSoup(get(base + '/careers', html=True), 'html.parser')
    # The initial HTML exposes only some cards; RoleBrowser contains the full list.
    for script in doc.find_all('script'):
        text = script.string or ''
        if '"RoleBrowser"' not in text or not text.lstrip().startswith('{'):
            continue
        for component in json.loads(text)['h'].values():
            if component['exportName'] == 'RoleBrowser':
                rows = component['props']['roles']
                total = re.search(r'\b(\d+) roles\b', doc.get_text(' ', strip=True))
                if total:
                    return unique([Job(j['id'], j['title'], j['location'], base + j['href'])
                                   for j in rows], int(total[1]))
    raise ValueError('missing role list or count')


def campus(get, key):
    apple = key == 'apple'
    base = 'https://jobs.apple.com' if apple else 'https://www.google.com/about/careers/applications/'
    def page(offset, size):
        url = base + ('/en-us/search?team=internships-STDNT-INTRN' if apple else
                      'jobs/results/?employment_type=INTERN')
        if key == 'deepmind':
            url = base + 'jobs/results/?company=DeepMind'
        doc = BeautifulSoup(get(url + (f'&page={offset // size + 1}' if offset else ''),
                                html=True), 'html.parser')
        count = re.search(r'(\d+) Result\(s\)' if apple else r'(\d+) jobs? matched',
                          doc.get_text(' ', strip=True))
        if not count:
            raise ValueError('missing results count')
        rows = []
        if apple:
            for link in doc.select('h3 a[href^="/en-us/details/"]'):
                parts = list(link.find_parent('li').stripped_strings)
                location = parts[parts.index('Location') + 1] if 'Location' in parts else ''
                rows.append(Job(link['href'].split('/')[3], link.get_text(strip=True),
                                location, base + link['href']))
        else:
            for link in doc.select('a[href^="jobs/results/"]'):
                match = re.match(r'jobs/results/(\d+)-', link['href'])
                if match:
                    parts = list(link.find_parent('li').stripped_strings)
                    location = parts[parts.index('place') + 1] if 'place' in parts else ''
                    rows.append(Job(match[1], parts[0], location, base + link['href']))
        return int(count[1]), rows
    return paged(page, 20)


def oracle(get, key):
    host, site = {'oracle': ('eeho.fa.us2', 'CX_45001'), 'jpmc': ('jpmc.fa', 'CX_1001'),
                  'ford': ('efds.fa.em5', 'CX_1'), 'fortinet': ('edel.fa.us2', 'CX_2001'),
                  'uber': ('iaziqy.fa.ocs', 'CX_1'), 'nokia': ('fa-evmr-saasfaprod1.fa.ocs', 'CX_1'),
                  'akamai': ('fa-extu-saasfaprod1.fa.ocs', 'CX_1'),
                  'goldman': ('hdpc.fa.us2', 'cx_3001'),
                  'ti': ('edbz.fa.us2', 'CX')}[key]
    base = f'https://{host}.oraclecloud.com'
    def page(offset, size):
        # Uber's keyword search matches "internal" but misses some engineering internships.
        term = '' if key in ('uber', 'goldman', 'akamai') else 'keyword=intern,'
        url = (base + '/hcmRestApi/resources/latest/recruitingCEJobRequisitions'
               f'?onlyData=true&expand=requisitionList&finder=findReqs;siteNumber={site},'
               f'limit={size},offset={offset},{term}sortBy=POSTING_DATES_DESC')
        data = get(url)['items'][0]
        return data['TotalJobsCount'], [Job(str(j['Id']), j['Title'], j.get('PrimaryLocation') or '',
                f"{base}/hcmUI/CandidateExperience/en/sites/{site}/job/{j['Id']}",
                description='\n'.join([j.get('ExternalDescriptionStr') or '', j.get('ExternalQualificationsStr') or '']))
                for j in data['requisitionList']]
    return paged(page, 25 if key in ('jpmc', 'ford') else 100)


def successfactors(get, key):
    host = {'bankofcanada': 'careers.bankofcanada.ca', 'celestica': 'careers.celestica.com',
            'nrc': 'recruitment-recrutement.nrc-cnrc.gc.ca', 'tsmc': 'ro.careers.tsmc.com'}[key]
    url = 'https://' + host + '/search/?q=intern'
    def page(offset, size):
        doc = BeautifulSoup(get(url + (f'&startrow={offset}' if offset else ''), html=True), 'html.parser')
        total = int(re.search(r'Results \d+ .+? \d+ of (\d+)', doc.get_text(' ', strip=True))[1])
        rows = []
        for card in doc.select('tr.data-row'):
            link = card.select_one('a.jobTitle-link')
            location = card.select_one('.jobLocation')
            rows.append(Job(link['href'].strip('/').split('/')[-1], link.get_text(strip=True),
                            location.get_text(strip=True) if location else '', urljoin(url, link['href'])))
        return total, rows
    return paged(page, 25)


def sap_pages(fetch):
    # SAP reorders tied hits. Try alternate page boundaries, but require
    # one stable reported total and exactly that many distinct requisitions.
    rows = {}
    total = None
    for size in (50, 25, 10):
        for offset in range(0, 600 * size, size):
            count, batch = fetch(offset, size)
            if total is None:
                total = count
            if count != total:
                raise Incomplete('SAP total changed', rows.values())
            rows.update((job.id, job) for job in batch)
            if len(rows) > total:
                raise Incomplete('SAP inconsistent results', rows.values())
            if offset + size >= total:
                if len(rows) == total:
                    return list(rows.values())
                break
            if not batch:
                break
    raise Incomplete('SAP overlapping pages', rows.values())


def dwave_api(get):
    entries = get('https://ats.rippling.com/api/v1/board/d-wave-quantum/jobs')
    jobs = {}
    locations = {}
    for row in entries:
        uid = row['uuid']
        url = 'https://ats.rippling.com/d-wave-quantum/jobs/' + uid
        if row['url'] != url or (uid in jobs and jobs[uid].title != row['name']):
            raise ValueError('unexpected D-Wave listing')
        labels = locations.setdefault(uid, [])
        label = row['workLocation']['label']
        if label not in labels:
            labels.append(label)
        jobs[uid] = Job(uid, row['name'], ' / '.join(labels), url)
    return list(jobs.values())


def site(get, key):
    if key == 'dwave':
        try:
            jobs = dwave_api(get)
            if jobs:
                return jobs
        except (ValueError, KeyError, TypeError, OSError):
            pass  # The HTML board exposes a separate, count-checked feed.
    url = {
        'ea': 'https://jobs.ea.com/en_US/careers/SearchJobs/Intern',
        'netapp': 'https://careers.netapp.com/category/internships-jobs/27600/8608640/1',
        'arm': 'https://careers.arm.com/search-jobs/intern/33099/1',
        'sap': 'https://jobs.sap.com/en/jobs/?search=intern',
        'riot': 'https://www.riotgames.com/en/work-with-us/jobs',
        'dwave': 'https://ats.rippling.com/d-wave-quantum?page=0&pageSize=100',
        'whatnot': 'https://www.whatnot.com/careers/discover',
        'deshaw': 'https://www.deshaw.com/careers',
        'supercell': 'https://supercell.com/en/careers/',
        'terminal': 'https://www.terminal.io/openings',
    }[key]
    def page(offset, size):
        suffix = {'ea': f'/?jobRecordsPerPage=20&jobOffset={offset}',
                  'arm': f'?p={offset // size + 1}'}
        request_url = url + (suffix.get(key, '') if offset else '')
        if key == 'sap':
            request_url += f'&pageSize={size}' + (f'&page={offset // size + 1}' if offset else '')
        doc = BeautifulSoup(get(request_url, html=True), 'html.parser')
        text = doc.get_text(' ', strip=True)
        rows = {}
        if key == 'ea':
            total = int(re.search(r'of\s+(\d+)\s+results', text, re.I)[1])
            for a in doc.select('a[href^="https://jobs.ea.com/en_US/careers/JobDetail/"]'):
                uid = a['href'].split('/')[-1]
                if uid not in rows:
                    parts = list(a.parent.parent.stripped_strings)
                    rows[uid] = Job(uid, a.get_text(strip=True), parts[1], a['href'])
        elif key == 'sap':
            total = int(re.search(r'(\d+) jobs? found', text)[1])
            for card in doc.select('article'):
                a = card.select_one('h2 a[href^="/en/jobs/"]')
                if a:
                    parts = list(card.stripped_strings)
                    uid = a['href'].split('/')[3]
                    location = parts[parts.index('Locations') + 2] if 'Locations' in parts else ''
                    rows[uid] = Job(uid, a.get_text(strip=True), location, urljoin(url, a['href']))
        elif key == 'arm':
            total = int(re.search(r'(\d+) results? found for intern', text, re.I)[1])
            for a in doc.select('#search-results-jobs a[data-job-id]'):
                uid = a['data-job-id']
                location = a.find_parent('li').select_one('.location')
                rows[uid] = Job(uid, a.get_text(strip=True), location.get_text(strip=True) if location else '',
                                urljoin(url, a['href']))
        else:
            total = int(re.search(r'(\d+) results? for Internships', text, re.I)[1])
            for a in doc.select('#search-results-list a[href^="/job/"]'):
                parts = list(a.stripped_strings)
                uid = a['href'].split('/')[-1]
                rows[uid] = Job(uid, parts[0], ' '.join(parts[1:]),
                                'https://careers.netapp.com' + a['href'])
            if len(rows) != total:
                raise Incomplete('NetApp additional pages', rows.values())
        return total, list(rows.values())
    if key == 'sap':
        return sap_pages(page)
    if key in ('netapp', 'ea', 'arm'):
        return paged(page, 15 if key == 'arm' else 20)
    doc = BeautifulSoup(get(url, html=True), 'html.parser')
    if key == 'terminal':
        # This board also hosts partner jobs. Attribute only Terminal's own positions.
        props = json.loads(doc.select_one('#__NEXT_DATA__').string)['props']['pageProps']
        total = int(re.search(r'Showing All Jobs\s+(\d+) results?', doc.get_text(' ', strip=True), re.I)[1])
        entries = props['marketingJobs']['allJobs']
        ids = {r['id'] for r in props['allJobsData']['job']}
        if len(ids) != total or len(entries) != total or {e['id'] for e in entries} != ids:
            raise ValueError('Terminal directory count mismatch')
        jobs = []
        for entry in entries:
            if entry['title'] != 'Terminal - Internal Roles':
                continue
            uid = str(entry['id'])
            link = doc.select_one(f'a[href^="/engineers/job-openings/"][href*="/terminal-internal-roles/{uid}/"]')
            if not link:
                raise ValueError('Terminal internal job link missing')
            jobs.append(Job(uid, entry['subtitle'].strip(), '', urljoin(url, link['href'])))
        return unique(jobs)
    if key == 'dwave':
        state = json.loads(doc.select_one('#__NEXT_DATA__').string)['props']['pageProps']['dehydratedState']
        data = state['queries'][0]['state']['data']
        return unique([Job(j['id'], j['name'], ' / '.join(loc['name'] for loc in j['locations']),
                           url.split('?')[0] + '/jobs/' + j['id']) for j in data['items']], data['totalItems'])
    if key == 'riot':
        total = int(re.search(r'Open Positions:\s*(\d+)', doc.get_text(' ', strip=True))[1])
        return unique([Job(a['href'].split('/')[-1], parts[0], parts[-1], urljoin(url, a['href']))
                       for a in doc.select('a[href^="/en/j/"]')
                       if (parts := list(a.stripped_strings))], total)
    if key == 'whatnot':
        total = int(re.search(r'Showing\s+(\d+) matching jobs', doc.get_text(' ', strip=True))[1])
        return unique([Job(a['href'].split('/')[-1], a.get_text(strip=True),
                       ' / '.join(list(a.parent.parent.stripped_strings)[1:-1]), urljoin(url, a['href']))
                       for a in doc.select('a[href^="/careers/roles/"]') if a.get_text(strip=True) != 'View Job'], total)
    if key in ('deshaw', 'supercell'):
        data = json.loads(doc.select_one('#__NEXT_DATA__').string)['props']['pageProps']
        if key == 'deshaw':
            if data.get('jobsFetchingError'):
                raise ValueError('careers site error')
            return unique([Job(str(j['id']), j['displayName'], ', '.join(v['name'] for v in j['office']),
                    url + '/' + j['data']['jobUrl'].lower()) for j in data['internships']
                    if j['data']['activeOnJobsListing']])
        return unique([Job(j['id'], j['title'], j['location'], url + j['slug'] + '/' + j['id'] + '/')
                       for j in data['postings']])
    raise ValueError('unrecognized employer')


ADAPTERS = {**CAREERS, 'ashby': ashby, 'gh': greenhouse, 'lever': lever,
            'amazon': amazon, 'jibe': jibe, 'eightfold': eightfold, 'shopify': shopify,
            'site': site, 'sf': successfactors, 'campusmap': workday_campus_map,
            'atlassian': atlassian, 'campus': campus, 'oracle': oracle,
            'lever-eu': lambda g, k: lever(g, k, True), 'wd': workday,
            'smart': smart, 'workable': workable, 'program': spacexsi}
limits = {kind: threading.Semaphore(5 if kind == 'wd' else 2) for kind in ADAPTERS}


def read_board(board):
    kind, key = board.split(':', 1)
    if not re.fullmatch(r'[\w.-]+(/[\w-]+)?', key):
        raise ValueError('bad source identifier')
    with limits[kind]:
        return ADAPTERS[kind](Client(), key)


def career_page(url, student):
    """Fallback evidence only. Never treat a working landing page as exhaustive."""
    if urlsplit(url).scheme != 'https':
        raise ValueError('no HTTPS careers page')
    doc = BeautifulSoup(Client()(url, html=True), 'html.parser')
    rows = {}
    for a in doc.select('a[href]'):
        title = a.get_text(' ', strip=True)
        if not student.search(title) or len(title) > 180:
            continue
        href = urljoin(url, a['href']).split('#')[0]
        parts = urlsplit(href)
        ident = re.search(r'(?:/|[-_=])(\d{5,}|[a-f0-9-]{36})(?:[/?&]|$)', href, re.I)
        if ident and parts.scheme == 'https' and re.search(r'job|career|position|posting', href, re.I):
            rows[href] = Job(ident[1], title, '', href)
    raise Incomplete('careers page only', rows.values())
