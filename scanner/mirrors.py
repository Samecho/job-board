"""Secondary public board snapshots, never a substitute for a failed or stale import."""
from datetime import datetime, timezone, timedelta
from functools import lru_cache
import hashlib
from pathlib import Path
from urllib.parse import urlsplit
import tempfile
import time
from threading import Lock

import requests

from common import Client, Job, STUDENT, unique

BASE = 'https://storage.stapply.ai/jobs/v1/'
# Exact employer and URL ownership checks. Shared ATS names alone are ambiguous.
SOURCES = {
    'zhipu': ('moka', 'zphz', 'app.mokahr.com/social-recruitment/zphz/148983#'),
    'oracle': ('oracle', 'Oracle', 'eeho.fa.us2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_45001/job/'),
    'fortinet': ('oracle', 'Fortinet', 'edel.fa.us2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1/job/'),
    'vector': ('adp', 'Vector Institute', 'workforcenow.adp.com/mascsr/default/mdf/recruitment/recruitment.html?cid=4ed2be93-8bc5-40e2-915f-931884eac404&'),
    'tesla': ('tesla', 'Tesla', 'www.tesla.com/careers/search/job/'),
    'meta': ('meta', 'Meta', 'www.metacareers.com/jobs/'),
    'bytedance': ('bytedance', 'ByteDance', 'joinbytedance.com/search/'),
    'groq': ('gem', 'Groq', 'jobs.gem.com/groq/'),
    'retool': ('gem', 'Retool', 'jobs.gem.com/retool/'),
    'cyera': ('comeet', 'Cyera', 'www.comeet.com/jobs/cyera/17.008/'),
    'twosigma': ('avature', 'Two Sigma', 'careers.twosigma.com/careers/JobDetail/'),
    'ibm': ('avature', 'IBM', 'careers.ibm.com/en_US/careers/JobDetail'),
    'epic': ('avature', 'Epic Systems', 'epic.avature.net/Careers/FolderDetail/'),
    'mlp': ('eightfold', 'Millennium Management', 'mlp.eightfold.ai/careers/job/'),
    'lam': ('eightfold', 'Lam Research', 'lamresearch.eightfold.ai/careers/job/'),
    'morgan': ('eightfold', 'Morgan Stanley', 'morganstanley.eightfold.ai/careers/job/'),
    'stm': ('eightfold', 'STMicroelectronics', 'stmicroelectronics.eightfold.ai/careers/job/'),
    'microsoft': ('eightfold', 'Microsoft', 'microsoft.eightfold.ai/careers/job/'),
    'qualcomm': ('eightfold', 'Qualcomm', 'qualcomm.eightfold.ai/careers/job/'),
    'minimax': ('feishu_hire', 'MiniMax', 'vrfi1sk8a0.jobs.feishu.cn/'),
    '01ai': ('feishu_hire', '零一万物AGI', '01ai.jobs.feishu.cn/'),
    'moonshot': ('moka', 'moonshot', 'app.mokahr.com/social-recruitment/moonshot/',
                 'app.mokahr.com/campus-recruitment/moonshot/'),
    'deepseek': ('moka', 'high-flyer', 'app.mokahr.com/social-recruitment/high-flyer/140576#'),
    'nutanix': ('jobvite', 'Nutanix', 'jobs.jobvite.com/nutanix/job/'),
    'mda': ('ukg', 'MDA Space', 'recruiting.ultipro.ca/MAC5000MCDW/JobBoard/664818ff-3594-4bec-9f30-3394e59e19f3/'),
    'mda-us': ('ukg', 'MDA', 'recruiting.ultipro.ca/MAC5000MCDW/JobBoard/4f9bafdd-9002-4e06-975a-bcaae5edaf84/'),
    'dayforce': ('dayforce', 'Dayforce', 'jobs.dayforcehcm.com/en-US/mydayforce/ALLJOBS/',
                 'jobs.dayforcehcm.com/fr-CA/mydayforce/ALLJOBS/',
                 'jobs.dayforcehcm.com/en-US/mydayforce/alljobs/jobs/',
                 'jobs.dayforcehcm.com/fr-CA/mydayforce/alljobs/jobs/'),
    'mediatek': ('beisen', 'MediaTek', 'mediatek.zhiye.com/portal/'),
    'rippling': ('rippling', 'Rippling', 'ats.rippling.com/rippling/'),
    'dwave': ('rippling', 'D-Wave Quantum', 'ats.rippling.com/d-wave-quantum/jobs/'),
    'anaconda': ('rippling', 'Anaconda', 'ats.rippling.com/anaconda/'),
}
_locks = {config[0]: Lock() for config in SOURCES.values()}
_manifest_lock = Lock()


def fresh(timestamp):
    age = datetime.now(timezone.utc) - datetime.fromisoformat(timestamp.replace('Z', '+00:00'))
    if not timedelta(minutes=-10) <= age <= timedelta(hours=36):
        raise ValueError('stale or future snapshot')


@lru_cache(maxsize=1)
def manifest():
    data = Client()(BASE + 'manifest.json')
    fresh(data['generated_at'])
    return data


def wait_for_workday_manifest():
    # The publisher replaces Parquet files before replacing the shared manifest.
    # Wait before any workers start so none cache a mix of two generations.
    url = BASE + 'workday/jobs.parquet'
    try:
        with requests.head(url, timeout=(6, 10), allow_redirects=False) as response:
            if response.status_code != 200 or not response.headers.get('Content-Length', '').isdigit():
                return
            length = int(response.headers['Content-Length'])
    except requests.RequestException:
        return  # HEAD is optional. The download still checks both size and digest.
    for attempt in range(16):
        info = manifest()['by_ats']['workday']
        if info['parquet_size_bytes'] == length:
            return
        if attempt == 15:
            raise ValueError('Workday manifest out of sync')
        print('Workday mirror rotating; rechecking manifest in 3 minutes', flush=True)
        time.sleep(180)
        manifest.cache_clear()


def verify(path, meta):
    with path.open('rb') as file:
        checksum = hashlib.file_digest(file, 'sha256').hexdigest()
    if path.stat().st_size != meta['parquet_size_bytes'] or checksum != meta['parquet_sha256']:
        raise ValueError('mirror size or checksum mismatch')


def download(ats, path, meta):
    url = BASE + ('tenant_status.parquet' if ats == 'tenant_status' else ats + '/jobs.parquet')
    cap = 950_000_000 if ats == 'workday' else 160_000_000
    if meta['parquet'] != url or not 0 < meta['parquet_size_bytes'] <= cap:
        raise ValueError('unexpected file or size')
    with requests.get(url, stream=True, timeout=(8, 60), allow_redirects=False) as response:
        response.raise_for_status()
        with path.open('wb') as file:
            for chunk in response.iter_content(262144):
                file.write(chunk)
                if file.tell() > meta['parquet_size_bytes']:
                    raise ValueError('mirror too large')


@lru_cache(maxsize=None)
def files(ats):
    # One validated local file per provider for the lifetime of this scan.
    with _manifest_lock:
        data = manifest()
    if ('ashby' if ats == 'tenant_status' else ats) in data['stale_sources']:
        raise ValueError('provider marked stale')
    info = data['tenant_status'] if ats == 'tenant_status' else data['by_ats'][ats]
    temp = tempfile.TemporaryDirectory()
    path = Path(temp.name) / 'jobs.parquet'
    download(ats, path, info)
    verify(path, info)
    return temp, str(path), info['rows']


def empty_ashby_tenant(slug, company):
    """An empty API response is not evidence by itself. Require an exact, recent tenant check."""
    import duckdb
    _, path, expected = files('tenant_status')
    with duckdb.connect(config={'threads': 2, 'memory_limit': '300MB',
                                'autoinstall_known_extensions': False,
                                'autoload_known_extensions': False}) as db:
        if db.execute('select count(*) from read_parquet(?)', [path]).fetchone()[0] != expected:
            raise ValueError('tenant row count mismatch')
        rows = db.execute("""select status, jobs, error, checked_at from read_parquet(?)
                           where ats='ashby' and slug=? and name=? and url=?""",
                           [path, slug, company, 'https://jobs.ashbyhq.com/' + slug]).fetchall()
    if len(rows) != 1 or rows[0][0] != 'empty' or rows[0][1] != 0 or rows[0][2]:
        raise ValueError('unconfirmed Ashby tenant')
    checked = rows[0][3]
    if isinstance(checked, datetime):
        checked = checked.isoformat()
    fresh(checked)
    return checked


def read(key):
    import duckdb
    ats, company, *paths = SOURCES[key]
    prefixes = tuple('https://' + p for p in paths)
    with _locks[ats]:
        _, path, expected = files(ats)
    with duckdb.connect(config={'threads': 2, 'memory_limit': '300MB',
                                'autoinstall_known_extensions': False,
                                'autoload_known_extensions': False}) as db:
        if db.execute('select count(*) from read_parquet(?)', [path]).fetchone()[0] != expected:
            raise ValueError('mirror row count mismatch')
        rows = db.execute('''select ats_id, title, location, url, fetched_at, is_stale, requisition_id,
                                    case when regexp_matches(title, ?, 'i') then description end, posted_at, application_deadline
                             from read_parquet(?) where company = ? and ats_type = ?''',
                          [STUDENT.pattern, path, company, ats]).fetchall()
    jobs, timestamps = [], set()
    for uid, title, location, url, timestamp, stale, req, description, posted, deadline in rows:
        if not url.startswith(prefixes):
            if key == 'deepseek':
                continue  # Other High-Flyer boards do not belong to DeepSeek.
            raise ValueError('mirror employer URL mismatch')
        if stale or not timestamp:
            raise ValueError('stale employer rows')
        if key in ('microsoft', 'qualcomm'):
            uid = req or uid
            official = 'apply.careers.microsoft.com' if key == 'microsoft' else 'careers.qualcomm.com'
            url = url.replace(key + '.eightfold.ai/', official + '/', 1)
        jobs.append(Job(str(uid), title, location or '', url, description=description, posted=posted, deadline=deadline))
        timestamps.add(timestamp)
    if not jobs:
        raise ValueError('no employer rows')
    for timestamp in timestamps:
        fresh(timestamp)
    return unique(jobs), min(timestamps)


def workday_rows(board, rows):
    """Workday tenant and site together identify the employer, not the display name."""
    host, site = board.removeprefix('wd:').split('/')
    domain = host + '.myworkdayjobs.com'
    jobs = {}
    times = set()
    for title, location, url, timestamp, stale, description, *dates in rows:
        p = urlsplit(url)
        path = p.path.removeprefix('/en-US/')
        parts = path.lstrip('/').split('/', 1)
        if (p.scheme != 'https' or p.netloc != domain or p.query or p.fragment or len(parts) != 2
                or parts[0].lower() != site.lower() or not parts[1].startswith('job/')
                or '_' not in parts[1] or '..' in parts[1].split('/')):
            raise ValueError('Workday tenant or site mismatch')
        if stale or not timestamp:
            raise ValueError('stale Workday row')
        times.add(timestamp)
        # Several locations may link to the same requisition. Keep the newest canonical link.
        uid = parts[1].rsplit('_', 1)[-1]
        job = Job(uid, title, location or '', f'https://{domain}/en-US/{site}/{parts[1]}',
                  description=description, posted=dates[0] if dates else None, deadline=dates[1] if dates else None)
        if uid not in jobs or timestamp > jobs[uid][0]:
            jobs[uid] = (timestamp, job)
    if not jobs:
        raise ValueError('no matching Workday site')
    fresh(min(times))
    fresh(max(times))
    return [j for _, j in jobs.values()], min(times)


def workday_batch(boards):
    """One verified download and one column scan, instead of thousands of paged requests."""
    import duckdb
    hosts = {}
    for board in boards:
        tenant, site = board[3:].split('/')
        hosts[(tenant + '.myworkdayjobs.com', site.lower())] = board
    wait_for_workday_manifest()
    _, path, expected = files('workday')
    groups = {}
    with duckdb.connect(config={'threads': 2, 'memory_limit': '500MB',
                                'autoinstall_known_extensions': False,
                                'autoload_known_extensions': False}) as db:
        if db.execute('select count(*) from read_parquet(?)', [path]).fetchone()[0] != expected:
            raise ValueError('Workday row count mismatch')
        entries = db.execute("""select title, location, url, fetched_at, is_stale,
                                       case when regexp_matches(title, ?, 'i') then description end, posted_at, application_deadline
                         from read_parquet(?)
                         where ats_type = 'workday' and split_part(url, '/', 3) in (select unnest(?))""",
                         [STUDENT.pattern, path, sorted({h for h, _ in hosts})])
        while chunk := entries.fetchmany(4096):
            for row in chunk:
                p = urlsplit(row[2])
                site = p.path.removeprefix('/en-US/').lstrip('/').split('/')[0]
                board = hosts.get((p.netloc, site.lower()))
                if board:
                    groups.setdefault(board, []).append(row)
    batches = {}
    for board, rows in groups.items():
        try:
            batches[board] = workday_rows(board, rows)
        except (TypeError, ValueError) as exc:
            print(board, 'invalid public mirror:', str(exc)[:80])
    return batches
