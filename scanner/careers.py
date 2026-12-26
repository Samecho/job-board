"""Employer-owned listings that don't use the standard board APIs."""
import json
import re
import subprocess
from pathlib import Path
from urllib.parse import urljoin, urlsplit, parse_qs

from bs4 import BeautifulSoup

from common import Job, Incomplete, paged, unique


def rendered(get, key):
    if key not in ('xanadu', 'zhipu', 'alibaba', 'cse'):
        raise ValueError('unsupported rendered board')
    output = subprocess.run(['node', str(Path(__file__).with_name('rendered.cjs')), key],
                            capture_output=True, timeout=420, check=True)
    return unique([Job(**row) for row in json.loads(output.stdout)])


def helicone(get, key):
    base = 'https://jobs.dover.com'
    company = get(base + '/api/v1/careers-page-slug/helicone')
    if company['name'] != 'Helicone' or company['slug'] != 'helicone':
        raise ValueError('unexpected employer')
    groups = get(base + '/api/v1/job-groups/' + company['id'] + '/job-groups')
    return unique([Job(j['id'], j['title'], ', '.join(loc['name'] for loc in j['locations']),
                       base + '/Helicone/' + j['id']) for group in groups for j in group['jobs']
                   if j['is_published'] and not j['is_sample']])


def kuaishou(get, key):
    base = 'https://campus.kuaishou.cn'
    def page(offset, size):
        data = get(base + '/recruit/campus/e/api/v1/open/positions/simple',
                   body={'recruitSubProjectCodes': ['20271772783534'],
                         'pageSize': size, 'pageNum': offset // size + 1})
        if data['code'] != 0:
            raise ValueError('campus search error')
        result = data['result']
        rows = []
        for r in result['list']:
            if r['positionNatureCode'] != 'intern' or r['positionStatusCode'] != 'Release':
                raise ValueError('campus filter changed')
            uid = str(r['id'])
            loc = ', '.join(x.get('name') or x.get('dictName') or '' for x in r.get('workLocationDicts') or [])
            rows.append(Job(uid, r['name'], loc, base + '/#/campus/job-info/' + uid))
        return result['total'], rows
    return paged(page, 10)


def number(pattern, doc):
    match = re.search(pattern, ' '.join(doc.get_text(' ', strip=True).replace(',', '').split()), re.I)
    if not match:
        raise ValueError('missing advertised count')
    return int(match[1])


def avature(get, key):
    base, size, field, term = {
        'tsmc': ('https://careers.tsmc.com/en_US/careers', 10, 'job', 'intern'),
        'bloomberg': ('https://bloomberg.avature.net/careers', 12, 'job', 'intern'),
        'siemens': ('https://jobs.siemens.com/en_US/externaljobs', 6, 'folder', 'internship'),
    }[key]
    def page(offset, limit):
        url = f'{base}/SearchJobs/{term}'
        if offset:
            url += f'/?{field}RecordsPerPage={limit}&{field}Offset={offset}'
        doc = BeautifulSoup(get(url, html=True), 'html.parser')
        total = number(r'\bof (\d+) results?', doc)
        rows = []
        for a in doc.select('article h3 a[href*="JobDetail"]'):
            url = urljoin(base, a['href'])
            p = urlsplit(url)
            uid = parse_qs(p.query).get('jobId', [p.path.split('/')[-1]])[0]
            parts = list(a.find_parent('article').stripped_strings)
            rows.append(Job(uid, a.get_text(strip=True), parts[1], url))
        return total, rows
    return paged(page, size)


def talentbrew(get, key):
    host, org = {'intuit': ('jobs.intuit.com', '27595'),
                 'synopsys': ('careers.synopsys.com', '44408')}[key]
    base = f'https://{host}/search-jobs/intern/{org}/1'
    def page(offset, size):
        url = base + (f'?p={offset//size + 1}' if offset else '')
        doc = BeautifulSoup(get(url, html=True), 'html.parser')
        total = number(r'(\d+) jobs (?:found for|related to)', doc)
        rows = []
        for a in doc.select('#search-results-list a[href^="/job/"]'):
            title, location, *_ = a.stripped_strings
            rows.append(Job(a['href'].split('/')[-1], title, location, urljoin(url, a['href'])))
        return total, rows
    return paged(page, 15)


def phenom(get, key):
    url, host = {
        'splunk': ('https://careers.cisco.com/global/en/splunk/search-page', 'cisco.wd5.myworkdayjobs.com'),
        'thousandeyes': ('https://careers.cisco.com/global/en/thousandeyes/search-page', 'cisco.wd5.myworkdayjobs.com'),
        'borealis': ('https://jobs.rbc.com/ca/en/rbc-borealis', 'rbc.wd3.myworkdayjobs.com'),
        'yelp': ('https://www.yelp.careers/us/en/search-results?keywords=intern', 'icims.com'),
    }[key]
    def page(offset, size):
        text = get(url, params={'from': offset, 's': 1}, html=True)
        marker = '"eagerLoadRefineSearch":'
        data, _ = json.JSONDecoder().raw_decode(text, text.index(marker) + len(marker))
        rows = []
        for j in data['data']['jobs']:
            link = j['applyUrl'].removesuffix('/apply')
            if not ('.' + urlsplit(link).hostname).endswith('.' + host):
                raise ValueError('unexpected destination')
            rows.append(Job(str(j['jobId']), j['title'], j.get('location') or '', link))
        if data['status'] != 200 or data['hits'] != len(rows):
            raise ValueError('missing job cards')
        return data['totalHits'], rows
    return paged(page, 10)


def wolfram(get, key):
    base = 'https://wolframresearch.recruiterbox.com/'
    doc = BeautifulSoup(get(base, html=True), 'html.parser')
    return unique([Job(a['href'].strip('/').split('/')[-1], a.select_one('h3')['title'],
                       a.select_one('.js-job-list-opening-loc')['title'].strip(), urljoin(base, a['href']))
                   for a in doc.select('a[href^="/jobs/"]')], number(r'View (\d+) Openings?', doc))


def ssi(get, key):
    # This board's only link is deliberately unlisted in the general Ashby API.
    doc = BeautifulSoup(get('https://ssi.inc/', html=True), 'html.parser')
    links = doc.select('a[href^="https://jobs.ashbyhq.com/ssi/"]')
    if not links:
        raise ValueError('SSI application link missing')
    jobs = []
    for a in links:
        page = BeautifulSoup(get(a['href'], html=True), 'html.parser')
        j = json.loads(page.select_one('script[type="application/ld+json"]').string)
        if j['@type'] != 'JobPosting' or j['hiringOrganization']['name'] != 'SSI':
            raise ValueError('unexpected employer')
        jobs.append(Job(j['identifier']['value'], j['title'], '', a['href']))
    return unique(jobs)


def embedded(get, key):
    base = {'sanctuary': 'https://careers.kula.ai/sanctuary-ai',
            'abnormal': 'https://abnormal.ai/careers/open-roles',
            'bending': 'https://jobs.bendingspoons.com/positions'}[key]
    doc = BeautifulSoup(get(base, html=True), 'html.parser')
    if key == 'bending':
        data = json.loads(doc.select_one('#__NEXT_DATA__').string)['props']['pageProps']['list']
        return unique([Job(j['id'], j['jobTitle'], ' / '.join(v['title'] for v in j['officeLocations']),
                           base + '/' + j['id']) for j in data if not j['isEvent'] and j['status'] == 'active'])
    # Compare the public job cards with the embedded list; never execute page scripts.
    for script in doc.find_all('script'):
        raw = script.string or ''
        if not raw.startswith('self.__next_f.push(') or 'jobs\\":[' not in raw:
            continue
        text = json.loads(raw[raw.index('(') + 1:raw.rindex(')')])[1]
        data, _ = json.JSONDecoder().raw_decode(text, text.index('"jobs":[') + 7)
        if key == 'abnormal':
            urls = {a['href'].split('/')[-1]: urljoin(base, a['href'])
                    for a in doc.select('a[href^="/careers/jobs/"]')}
            return unique([Job(j['id'], j['title'], j['location'] or '', urls[j['id']])
                           for j in data], len(urls))
        cards = {a['href'].split('/')[-1].split('-')[0]: a
                 for a in doc.select('a[href^="/sanctuary-ai/"]')}
        rows = []
        for j in data:
            if not j['listed'] or j['is_confidential'] or not j['on_career_page']:
                continue
            uid = str(j['id'])
            a = cards[uid]
            parts = list(a.parent.stripped_strings)
            rows.append(Job(uid, j['title'], parts[2].lstrip('• '), urljoin(base, a['href'])))
        return unique(rows, len(cards))
    raise ValueError('public job metadata missing')


# These employers publish a single static directory. Account for every card,
# including duplicate department listings, and fail closed if pagination appears.
DIRECTORIES = {
    'forescout': ('https://jobs.jobvite.com/forescout/jobs', 'table.jv-job-list tbody tr'),
    'ross': ('https://jobs.jobvite.com/ross-video-careers/jobs', 'table.jv-job-list tbody tr'),
    'sakana': ('https://sakana.ai/careers/', 'ul.career-grid > li'),
    'csis': ('https://www.canada.ca/en/security-intelligence-service/corporate/csis-jobs/available-jobs.html',
             'article'),
    'renaissance': ('https://www.rentec.com/Careers.action', 'div[class~="md:flex"] > .flex-auto'),
    'fly': ('https://fly.io/jobs/', 'article'),
    'valve': ('https://www.valvesoftware.com/en/', '.job_opening'),
}


def directory(get, key):
    base, selector = DIRECTORIES[key]
    doc = BeautifulSoup(get(base, html=True), 'html.parser')
    if doc.select_one('[rel="next"], .pagination, a[href*="page=2"]') or re.search(
            r'\b(?:load more|show more jobs|next page)\b', ' '.join(doc.stripped_strings), re.I):
        raise ValueError('directory requires pagination')
    jobs = {}
    cards = doc.select(selector)
    applied = False
    for card in cards:
        a = card.select_one('a[href]')
        url = urljoin(base, a['href'])
        p = urlsplit(url)
        if p.hostname != urlsplit(base).hostname:
            raise ValueError('directory moved')
        uid = p.path.rstrip('/').split('/')[-1]
        title, location = a.get_text(' ', strip=True), ''
        if key in ('forescout', 'ross'):
            location = ' '.join(card.select_one('td.jv-job-list-location').stripped_strings)
        elif key == 'sakana':
            if p.path == '/applied-careers/':
                applied = True
                continue
            title = card.select_one('.career-card-title').get_text(strip=True)
            loc, contract, *_ = [item.get_text(strip=True) for item in card.select('.career-card-meta li')]
            location = loc
            if 'Intern' in contract:
                title += ' (' + contract + ')'
        elif key == 'fly':
            _, title, _, location, *_ = card.stripped_strings
        elif key == 'valve':
            uid = parse_qs(p.query)['job_id'][0]
        elif key == 'renaissance':
            uid = parse_qs(p.query)['selectedPosition'][0]
            location = list(card.parent.stripped_strings)[1]
        row = Job(uid, title, ' '.join(location.split()), url)
        if uid in jobs and row != jobs[uid]:
            raise Incomplete('conflicting job cards', jobs.values())
        jobs[uid] = row
    if applied:
        sub = BeautifulSoup(get('https://sakana.ai/applied-careers/', html=True), 'html.parser')
        positions = sub.select('#jobs a[href^="https://apply.workable.com/sakana-ai/j/"]')
        if not positions:
            raise Incomplete('missing applied team listings', jobs.values())
        for a in positions:
            uid = a['href'].rstrip('/').split('/')[-1]
            jobs[uid] = Job(uid, a.get_text(' ', strip=True), '', a['href'])
    return list(jobs.values())


def bamboo(get, key):
    base = 'https://solace.bamboohr.com/careers/'
    data = get(base + 'list')
    rows = []
    for j in data['result']:
        loc = j.get('location') or {}
        uid = str(j['id'])
        rows.append(Job(uid, j['jobOpeningName'], ', '.join(filter(None, [loc.get('city'),
                        loc.get('state')])), base + uid))
    return unique(rows, data['meta']['totalCount'])


def mathworks(get, key):
    base = 'https://www.mathworks.com/company/jobs/opportunities/'
    url = base + 'search?job_type_id%5B%5D=1755&location%5B%5D=0'
    jobs = {}
    total = None
    for page in range(1, 51):
        doc = BeautifulSoup(get(url if page == 1 else url + f'&page={page}', html=True), 'html.parser')
        facet = doc.select_one('#remove_job_facet_1755')
        if (not facet or 'Internships' not in facet.get_text()
                or not doc.select_one('.loc_filter option[selected][value="0"]')):
            raise Incomplete('MathWorks internship filters not applied', jobs.values())
        count = int(facet.select_one('.refine_category_count').get_text(strip=True))
        if total is not None and total != count:
            raise Incomplete('MathWorks total changed', jobs.values())
        total = count
        before = len(jobs)
        for card in doc.select('.search_result_desc'):
            link = card.select_one('.search_title a[href]')
            detail = urljoin(base, link['href']).split('?')[0]
            uid = detail.removeprefix(base).split('-')[0]
            if not detail.startswith(base) or not uid.isdigit():
                raise Incomplete('invalid MathWorks listing', jobs.values())
            loc = card.select_one('.additional_field span')
            jobs[uid] = Job(uid, link.get_text(strip=True), loc.get_text(strip=True) if loc else '', detail)
        if len(jobs) == total:
            return list(jobs.values())
        if len(jobs) == before or len(jobs) > total:
            break
    raise Incomplete('MathWorks count mismatch', jobs.values())


def cds(get, key):
    if key == 'cse':
        base = 'https://careers.cse-cst.gc.ca/en/careers-carrieres/students-etudiants/opportunities/'
        doc = BeautifulSoup(get(base, html=True), 'html.parser')
        total = number(r'Showing \d+ to \d+ of (\d+) entries', doc)
        if not total and doc.select_one('#searchTable tbody .dataTables_empty'):
            return []
        if total > len(doc.select('#searchTable tbody a[href]')):
            return unique(rendered(get, 'cse'), total)
        return unique([Job(a['href'], a.get_text(' ', strip=True), '', urljoin(base, a['href']))
                       for a in doc.select('#searchTable tbody a[href]')], total)
    if key == 'cursor':
        html = get('https://cursor.com/careers', html=True)
        doc = BeautifulSoup(html, 'html.parser')
        if doc.select_one('[aria-label="no open positions"]') and '"jobs":[]' in html.replace('\\', ''):
            return []
        raise ValueError('Cursor recruiting changed')
    doc = BeautifulSoup(get('https://digital.canada.ca/jobs/', html=True), 'html.parser')
    if 'Current postings There are no job openings at this time.' in ' '.join(doc.stripped_strings):
        return []
    raise ValueError('new CDS postings require review')


def nasa(get, key):
    if key != 'pathways':
        raise ValueError('unexpected NASA program')
    base = 'https://www.nasa.gov/careers/pathways/'
    index = BeautifulSoup(get(base + 'pathways-opportunities/', html=True), 'html.parser').find('main')
    overview = BeautifulSoup(get(base, html=True), 'html.parser').find('main')
    if not index or not overview or 'Pathways Opportunities' not in index.get_text(' ', strip=True):
        raise ValueError('missing NASA Pathways directory')
    # Many academic majors share one announcement. Check each federal job ID once.
    ids = set()
    for page in (index, overview):
        for link in page.select('a[href*="usajobs.gov/job/"]'):
            match = re.fullmatch(r'https://(?:www\.)?usajobs\.gov/job/(\d+)/?', link['href'])
            if not match:
                raise ValueError('unrecognized NASA job link')
            ids.add(match[1])
    if not 0 < len(ids) <= 80:
        raise ValueError('no verifiable NASA announcement list')
    active = []
    for uid in sorted(ids):
        url = 'https://www.usajobs.gov/job/' + uid
        doc = BeautifulSoup(get(url, html=True), 'html.parser').find('main')
        text = doc.get_text(' ', strip=True) if doc else ''
        if 'National Aeronautics and Space Administration' not in text or not doc.select_one('h1'):
            raise Incomplete('unverified USAJOBS employer', active)
        if 'This job announcement has closed' in text:
            continue
        if 'Accepting applications' not in text:
            raise Incomplete('unknown USAJOBS status', active)
        active.append(Job(uid, doc.h1.get_text(' ', strip=True) + ' (Pathways Internship)', 'United States', url))
    if not active and not re.search(r'available positions will be posted|applications? (?:are|have) closed',
                                    overview.get_text(' ', strip=True), re.I):
        raise ValueError('Pathways intake requires review')
    print('NASA Pathways:', len(ids), 'unique announcements checked,', len(active), 'open')
    return active


ADAPTERS = {'avature': avature, 'directory': directory, 'talentbrew': talentbrew, 'bamboo': bamboo,
            'nasa': nasa, 'mathworks': mathworks,
            'render': rendered, 'dover': helicone, 'kuaishou': kuaishou,
            'embedded': embedded, 'cds': cds, 'phenom': phenom, 'ssi': ssi, 'wolfram': wolfram}
