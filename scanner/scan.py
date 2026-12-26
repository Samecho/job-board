"""One daily snapshot. Public vacancy metadata only, no application data."""
import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
import json
import re
import sys
import time
from email.utils import parsedate_to_datetime

from boards import read_board, career_page, EMPTY_CAMPUS, confirm_openevidence_empty
from common import Client, Incomplete, STUDENT, error_text
from education import education_tags, plain_text
from intelligence import analyze
from enrich import enrich
import mirrors
from snapshot import publish, MIN_COMPANIES

ROOT = Path(__file__).resolve().parent
TIERS = ('S+', 'S', 'A+', 'A', 'B+')


def catalog():
    src = (ROOT.parent / 'frontend/src/data/catalog.ts').read_text(encoding='utf-8')
    data = json.loads(src[src.index('= [') + 2:src.rindex(']') + 1])
    selected = {str(c['id']): c for c in data if c['tier'] in TIERS}
    if not selected or len(selected) != sum(c['tier'] in TIERS for c in data):
        raise ValueError('invalid catalog')
    return selected


def retry_after(exc):
    while exc:
        response = getattr(exc, 'response', None)
        if response is not None and response.status_code == 429:
            value = response.headers.get('Retry-After', '')
            if value.isdigit():
                return time.time() + int(value)
            try:
                return parsedate_to_datetime(value).timestamp()
            except (ValueError, TypeError, OverflowError):
                break
        exc = exc.__cause__
    return 0


def listing(job):
    # Only classified signals, never full descriptions, leave the board adapter.
    text = plain_text(job.description) if isinstance(job.description, str) else ''
    return dict(id=job.id, title=job.title, location=job.location, url=job.url,
                analysis=analyze(job, text), **education_tags(job.title, text, plain=True))


def scan_board(board, url=None):
    mirror_time = None
    retry_at = 0
    try:
        if board.startswith('mirror:'):
            jobs, mirror_time = mirrors.read(board.split(':')[1])
        else:
            jobs = career_page(url, STUDENT) if url else read_board(board)
        if board == 'ashby:openevidence' and not jobs:
            mirror_time = confirm_openevidence_empty(Client())
        error = None
    except Incomplete as exc:
        jobs, error = exc.rows, error_text(exc)
        retry_at = retry_after(exc)
    except Exception as exc:
        jobs, error = [], error_text(exc)
        retry_at = retry_after(exc)
    return {'source': board, 'count': len(jobs), 'error': error,
            'mirrorAsOf': mirror_time, 'retryAt': retry_at,
            'confirmedEmpty': (board.startswith('cds:') or board in ('lever:spotify', 'nasa:pathways', 'ashby:character')
                              or (board == 'ashby:openevidence' and bool(mirror_time))
                               or board.removeprefix('gh:') in EMPTY_CAMPUS)
                              and not error and not jobs,
            'jobs': [listing(job) for job in jobs if STUDENT.search(job.title) or
                     board in ('amazon:intern', 'campus:google', 'campus:apple', 'site:deshaw',
                               'mathworks:internships', 'site:netapp', 'render:alibaba', 'kuaishou:campus')]}


def collect(boards, workers, cache=None, pages=None):
    results = {}
    with ThreadPoolExecutor(max_workers=workers) as pool:
        futures = {pool.submit(scan_board, b, (pages or {}).get(b)): b for b in boards}
        for f in as_completed(futures):
            result = f.result()
            key = futures[f]
            results[key] = result
            print(key, result['count'], len(result['jobs']), result['error'] or 'OK', flush=True)
            if cache:
                dest = cache / (key.replace(':', '_').replace('/', '_') + '.json')
                dest.write_text(json.dumps(result), encoding='utf-8')
    return results


def retry_failures(results, workers):
    retry = [b for b, v in results.items() if (v['error'] or (not v['count'] and not v.get('confirmedEmpty')))
             and not b.startswith('page:')
             and v['error'] not in ('HTTP 403', 'HTTP 404', 'HTTP 422', 'no independent listing count')]
    if retry:
        time.sleep(90)
        retry = [b for b in retry if results[b].get('retryAt', 0) <= time.time()]
        for b, new in collect(retry, min(workers, 6)).items():
            complete = not new['error'] and (new['count'] or new.get('confirmedEmpty'))
            if complete or new['count'] >= results[b]['count']:
                results[b] = new
    for board, employer in [('eightfold:microsoft', 'microsoft'), ('eightfold:qualcomm', 'qualcomm'),
                            ('site:dwave', 'dwave')]:
        direct = results.get(board)
        if direct and (direct['error'] or not direct['count']):
            backup = scan_board('mirror:' + employer)
            if not backup['error'] and backup['count'] and backup.get('mirrorAsOf'):
                backup['fallbackFor'] = board
                backup['fallbackReason'] = direct['error'] or 'empty directory'
                results[board] = backup


def bulk_workday(boards):
    # Hosted runners regularly receive HTTP 429 on these shared Workday clusters.
    requested = [b for b in boards if re.match(r'wd:[\w-]+\.wd(?:1|3|5|115|504)/', b)]
    if not requested:
        return {}
    try:
        batches = mirrors.workday_batch(requested)
    except Exception as exc:
        print('Workday bulk feed unavailable, checking boards directly:', error_text(exc))
        return {}
    results = {}
    for board, (jobs, timestamp) in batches.items():
        students = [job for job in jobs if STUDENT.search(job.title)]
        # Walmart Global Tech shares its tenant with hundreds of in-store health placements.
        if board == 'wd:walmart.wd504/WalmartExternal':
            students = [j for j in students if not re.search(
                r'\b(?:pharmacy (?:pre[- ]?)?grad|pharmacy intern|optician|optometry|pre grad intern - sam)', j.title, re.I)]
        candidates = [listing(job) for job in students]
        results[board] = {'source': 'mirror:' + board, 'count': len(jobs), 'error': None,
                          'mirrorAsOf': timestamp, 'jobs': candidates}
        print(board, len(jobs), len(candidates), 'via public snapshot', timestamp, flush=True)
    return results


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--workers', type=int, default=12)
    parser.add_argument('--workday-bulk', action='store_true', help='use verified public Workday data on rate-limited clusters')
    parser.add_argument('--audit', type=Path, help='isolated per-board diagnostics only')
    parser.add_argument('--report-from', type=Path, help='local diagnostic results, never used in CI')
    parser.add_argument('--output', type=Path, default=Path('.runtime/job-data'))
    parser.add_argument('--previous', type=Path)
    args = parser.parse_args()
    companies = catalog()
    if len(companies) < MIN_COMPANIES:
        raise ValueError('B+ catalog unexpectedly shrank; review coverage before publishing')
    sources = json.loads((ROOT / 'sources.json').read_text(encoding='utf-8'))
    for key, config in sources.items():
        if key in companies and config['name'] != companies[key]['name']:
            raise ValueError('source identity mismatch: ' + key)
    boards = list(dict.fromkeys(b for k in companies for b in sources.get(k, {}).get('boards', [])))
    if args.report_from:
        results = {}
        for file in args.report_from.glob('*.json'):
            data = json.loads(file.read_text(encoding='utf-8'))
            results[data.get('fallbackFor', data['source'])] = data
        return publish(companies, sources, results, args.output, args.previous)
    pages = {'page:' + k: c['career_url'] for k, c in companies.items()
             if not sources.get(k, {}).get('boards')}
    boards.extend(pages)
    if args.audit:
        args.audit.mkdir(exist_ok=True, parents=True)
        boards = [b for b in boards if not (args.audit / (b.replace(':', '_').replace('/', '_') + '.json')).exists()]
    results = bulk_workday(boards) if args.workday_bulk and not args.audit else {}
    results.update(collect([b for b in boards if b not in results], args.workers, args.audit, pages))
    print(Counter(v['error'] for v in results.values()))
    if args.audit:
        return 0
    retry_failures(results, args.workers)
    enrich(results, listing)
    return publish(companies, sources, results, args.output, args.previous)


if __name__ == '__main__':
    sys.exit(main())
