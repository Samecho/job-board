"""Best-effort JD supplements for verified listings. Never add jobs or change their URLs."""
from concurrent.futures import ThreadPoolExecutor
import json
import re
import time
from urllib.parse import urlsplit

from bs4 import BeautifulSoup
import requests

from common import Client, Job
from education import normalize
import mirrors

# Match by the complete employer-owned URL. These providers use branded front doors.
TENANTS = {
    'apply.careers.microsoft.com': 'microsoft.eightfold.ai',
    'careers.qualcomm.com': 'qualcomm.eightfold.ai',
    'jobs.ericsson.com': 'ericsson.eightfold.ai',
}
PAGES = ('jobs.sap.com', 'careers.netapp.com', 'careers.celestica.com',
         'careers.synopsys.com', 'careers.arm.com')
REGION = re.compile(r'\b(?:canada|united states|california|texas|washington|ontario|quebec|massachusetts|'
                    r'vancouver|toronto|ottawa|montreal|oregon|new york|us|usa|canadian)\b', re.I)


def reference(url):
    p = urlsplit(url)
    host = TENANTS.get(p.netloc, p.netloc)
    if p.scheme != 'https' or p.query or p.fragment:
        return None, None
    for ats, suffix in [('eightfold', '.eightfold.ai'), ('workday', '.myworkdayjobs.com'),
                        ('oracle', '.oraclecloud.com'), ('avature', '.siemens.com')]:
        if host.endswith(suffix):
            path = p.path.removeprefix('/en-US/') if ats == 'workday' else p.path
            return ats, 'https://' + host + '/' + path.strip('/')
    return None, None


def supplemental(row, text, posted, deadline, source, listing):
    if not isinstance(text, str) or len(text.strip()) < 250:
        return False
    job = Job(row['id'], row['title'], row['location'], row['url'], description=text,
              posted=posted or row['analysis'].get('posted'), deadline=deadline or row['analysis'].get('deadline'))
    updated = listing(job)
    if updated['analysis']['source'] != 'description':
        return False
    updated['analysis']['via'] = source
    row.update(updated)
    return True


def supplement_mirror(ats, rows, listing):
    import duckdb
    _, path, expected = mirrors.files(ats)
    with duckdb.connect(config={'threads': 2, 'memory_limit': '500MB',
                                'autoinstall_known_extensions': False, 'autoload_known_extensions': False}) as db:
        if db.execute('select count(*) from read_parquet(?)', [path]).fetchone()[0] != expected:
            raise ValueError('row count mismatch')
        matches = db.execute("""select url, title, description, posted_at, application_deadline, fetched_at
            from read_parquet(?) where ats_type = ? and not is_stale and fetched_at is not null
            and lower(rtrim(replace(url, '/en-US/', '/'), '/')) in (select unnest(?))
            order by fetched_at desc""", [path, ats, [key.lower() for key in rows]]).fetchall()
    for url, title, text, posted, deadline, stamp in matches:
        _, key = reference(url)
        if not key:
            continue
        # Workday tenant names differ in case, but the path and title must still agree.
        row = rows.get(key.lower())
        if not row or normalize(title or '') != normalize(row['title']):
            continue
        try:
            mirrors.fresh(stamp)
        except ValueError:
            continue
        if supplemental(row, text, posted, deadline, 'mirror', listing):
            rows.pop(key.lower())


def page_description(body):
    doc = BeautifulSoup(body, 'html.parser')
    for script in doc.select('script[type="application/ld+json"]'):
        try:
            data = json.loads(script.string or '')
        except ValueError:
            continue
        for node in data if isinstance(data, list) else [data]:
            if isinstance(node, dict) and node.get('@type') == 'JobPosting':
                return node
    return {}


def supplement_pages(host, rows, listing):
    # Only the selected hosts and job paths from the official lists. No redirect following.
    end = time.monotonic() + 75
    session = Client().session
    for row in rows[:40]:
        if time.monotonic() > end:
            break
        try:
            res = session.get(row['url'], allow_redirects=False, timeout=(4, 8))
            if res.status_code in (403, 429):
                break
            if res.status_code == 200:
                fields = page_description(res.text)
                supplemental(row, fields.get('description'), fields.get('datePosted'),
                             fields.get('validThrough'), 'official', listing)
        except (requests.RequestException, ValueError) as exc:
            print(host, 'detail unavailable:', type(exc).__name__)
            break
        time.sleep(.6)


def enrich(results, listing):
    providers, pages = {}, {}
    for result in results.values():
        for row in result['jobs']:
            if row.get('analysis', {}).get('source') not in ('title', 'partial'):
                continue
            ats, key = reference(row['url'])
            if ats:
                providers.setdefault(ats, {})[key.lower()] = row
                continue
            p = urlsplit(row['url'])
            if (p.scheme == 'https' and p.netloc in PAGES and p.path.startswith(('/en/jobs/', '/job/'))
                    and REGION.search(row['location'])):
                pages.setdefault(p.netloc, []).append(row)
    with ThreadPoolExecutor(max_workers=4) as pool:
        futures = [pool.submit(supplement_pages, host, rows, listing) for host, rows in pages.items()]
        for ats, rows in providers.items():
            try:
                supplement_mirror(ats, rows, listing)
            except Exception as exc:
                print(ats, 'optional detail feed unavailable:', type(exc).__name__)
        for future in futures:
            try:
                future.result()
            except Exception as exc:
                print('optional official details unavailable:', type(exc).__name__)
