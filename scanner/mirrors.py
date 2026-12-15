"""Secondary public board snapshots, never a substitute for a failed or stale import."""
from datetime import datetime, timezone, timedelta
from functools import lru_cache
import hashlib
from pathlib import Path
import tempfile
from threading import Lock

import requests

from common import Client, Job, unique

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
    'minimax': ('feishu_hire', 'MiniMax', 'vrfi1sk8a0.jobs.feishu.cn/'),
    '01ai': ('feishu_hire', '零一万物AGI', '01ai.jobs.feishu.cn/'),
    'moonshot': ('moka', 'moonshot', 'app.mokahr.com/social-recruitment/moonshot/',
                 'app.mokahr.com/campus-recruitment/moonshot/'),
    'deepseek': ('moka', 'high-flyer', 'app.mokahr.com/social-recruitment/high-flyer/140576#'),
    'nutanix': ('jobvite', 'Nutanix', 'jobs.jobvite.com/nutanix/job/'),
    'mda': ('ukg', 'MDA Space', 'recruiting.ultipro.ca/MAC5000MCDW/JobBoard/664818ff-3594-4bec-9f30-3394e59e19f3/'),
    'mda-us': ('ukg', 'MDA', 'recruiting.ultipro.ca/MAC5000MCDW/JobBoard/4f9bafdd-9002-4e06-975a-bcaae5edaf84/'),
    'dayforce': ('dayforce', 'Dayforce', 'jobs.dayforcehcm.com/en-US/mydayforce/ALLJOBS/',
                 'jobs.dayforcehcm.com/fr-CA/mydayforce/ALLJOBS/'),
    'mediatek': ('beisen', 'MediaTek', 'mediatek.zhiye.com/portal/'),
    'rippling': ('rippling', 'Rippling', 'ats.rippling.com/rippling/'),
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


def verify(path, meta):
    if (path.stat().st_size != meta['parquet_size_bytes']
            or hashlib.sha256(path.read_bytes()).hexdigest() != meta['parquet_sha256']):
        raise ValueError('mirror size or checksum mismatch')


def download(ats, path, meta):
    url = BASE + ats + '/jobs.parquet'
    if meta['parquet'] != url or not 0 < meta['parquet_size_bytes'] <= 160_000_000:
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
    if ats in data['stale_sources']:
        raise ValueError('provider marked stale')
    info = data['by_ats'][ats]
    temp = tempfile.TemporaryDirectory()
    path = Path(temp.name) / 'jobs.parquet'
    download(ats, path, info)
    verify(path, info)
    return temp, str(path), info['rows']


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
        rows = db.execute('''select ats_id, title, location, url, fetched_at, is_stale, requisition_id
                             from read_parquet(?) where company = ? and ats_type = ?''',
                          [path, company, ats]).fetchall()
    jobs, timestamps = [], set()
    for uid, title, location, url, timestamp, stale, req in rows:
        if not url.startswith(prefixes):
            if key == 'deepseek':
                continue  # Other High-Flyer boards do not belong to DeepSeek.
            raise ValueError('mirror employer URL mismatch')
        if stale or not timestamp:
            raise ValueError('stale employer rows')
        if key == 'microsoft':
            uid = req or uid
            url = url.replace('microsoft.eightfold.ai/', 'apply.careers.microsoft.com/')
        jobs.append(Job(str(uid), title, location or '', url))
        timestamps.add(timestamp)
    if not jobs:
        raise ValueError('no employer rows')
    for timestamp in timestamps:
        fresh(timestamp)
    return unique(jobs), min(timestamps)
