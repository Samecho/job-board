"""Merge one public scan, without opening the browser or any local application store."""
import json
import re
from datetime import datetime, timezone

from education import DEGREES

MAX_MISSING = 10
MIN_COMPANIES = 439
PRIORITY = {35, 36, 38, 39, 51, 52, 53, 58, 96, 113, 119, 121, 158, 231, 440}


def job_key(job):
    if job['companyId'] in ('39', '245'):
        # Microsoft and RBC expose different detail URLs for the same requisition.
        return job['companyId'], '', job['id']
    return job['companyId'], job['url'].split('?')[0], job['id']


def build(companies, sources, results, previous, now):
    today = now[:10]
    coverage, current = [], {}
    old = {job_key(job): job for job in previous.get('jobs', [])}
    seen_urls = {}
    for cid, company in sorted(companies.items(), key=lambda item: bool(sources.get(item[0], {}).get('via'))):
        config = sources.get(cid, {})
        boards = config.get('boards', [])
        via = config.get('via')
        brand = re.compile(r'\b(?:' + config['match'] + r')\b', re.I) if via else None
        matched = set()
        issues = []
        mirrors = {}
        fallback = None
        count = 0
        if not boards:
            issues.append('No verified board')
        if config.get('review'):
            issues.append(config['review'])
        for board in boards or ['page:' + cid]:
            result = results.get(board)
            if not result:
                issues.append(board + ': not checked')
                continue
            count += result['count']
            if result.get('mirrorAsOf'):
                mirrors[result['source']] = result['mirrorAsOf']
                fallback = result.get('fallbackReason')
            if result['error'] or (not result['count'] and not result.get('confirmedEmpty')):
                issues.append(board + ': ' + (result['error'] or 'empty list, needs verification'))
            for row in result['jobs']:
                if brand and not brand.search(row['title']):
                    continue
                if cid == '245' and not re.search(r'Borealis', row['title'], re.I):
                    continue
                job = {k: row[k] for k in ('id', 'title', 'location', 'url')}
                if row.get('analysis'):
                    job['analysis'] = {k: v for k, v in row['analysis'].items() if k in (
                        'source', 'via', 'skills', 'flags', 'sponsorship', 'modelReview', 'terms', 'termSource',
                        'starts', 'termConflict', 'graduation', 'deadline', 'posted', 'cap')}
                degrees = [level for level in DEGREES if level in row.get('degrees', [])]
                if degrees and row.get('degreeSource') in ('title', 'description'):
                    job.update(degrees=degrees, degreeSource=row['degreeSource'])
                if row.get('csMajor') is True:
                    job['csMajor'] = True
                if cid == '245':
                    job['id'] = re.sub(r'^(R-\d+)-\d+$', r'\1', job['id'])
                matched.add(job['id'])
                if via and job['url'] in seen_urls:
                    existing = seen_urls[job['url']]
                    aliases = existing.setdefault('alsoFor', [])
                    if cid not in aliases:
                        aliases.append(cid)
                    continue
                job['companyId'] = cid
                key = job_key(job)
                if key in current:
                    if (job.get('analysis', {}).get('source') == 'description'
                            and current[key].get('analysis', {}).get('source') != 'description'):
                        current[key].update(job)
                    continue
                job['firstSeen'] = old.get(key, {}).get('firstSeen', today)
                job['lastSeen'] = today
                job['absences'] = 0
                current[key] = job
                seen_urls[job['url']] = job
        if cid == '245' and 'phenom:borealis' not in boards:
            issues.append('Borealis directory not configured')
        coverage.append({'id': cid, 'name': company['name'], 'tier': company['tier'], 'boards': boards,
                         'via': via, 'evidence': config.get('evidence'), 'candidates': len(matched), 'fallback': fallback,
                         'careerUrl': company['career_url'], 'count': count, 'issues': issues, 'mirrors': mirrors,
                         'priority': int(cid) in PRIORITY})
    verified = {c['id'] for c in coverage if not c['issues']}
    missing = len(companies) - len(verified)
    observed = len(current)
    analyzed = sum(j.get('analysis', {}).get('source') == 'description' for j in current.values())
    # Absence only counts once per fully fetched day. Never close a role on network failure.
    for key, job in old.items():
        if key in current or job['companyId'] not in companies:
            continue
        job = job.copy()
        job['retained'] = True
        if job['companyId'] in verified and today != previous['generatedAt'][:10]:
            job['absences'] += 1
        if job['absences'] < 2:
            current[key] = job
    jobs = sorted(current.values(), key=lambda j: (j['companyId'], j['id'], j['url']))
    stats = {'companies': len(companies), 'complete': len(verified), 'missing': missing,
             'shared': sum(bool(c['via']) and not c['issues'] for c in coverage),
             'mirrored': sum(bool(c['mirrors']) and not c['via'] and not c['issues'] for c in coverage),
             'unconfigured': sum(not sources.get(k, {}).get('boards') for k in companies),
             'partial': sum(bool(c['issues']) and c['count'] > 0 for c in coverage),
             'current': observed, 'descriptions': analyzed,
             'priorityMissing': [c['name'] for c in coverage if c['issues'] and c['priority']],
             'limit': MAX_MISSING}
    return dict(version=1, generatedAt=now, stats=stats, companies=coverage, jobs=jobs)


def report(data):
    s = data['stats']
    lines = ['# InternRadar daily scan', '', data['generatedAt'], '',
             f"Complete sources: **{s['complete']}/{s['companies']}**. "
             f"Unverified: **{s['missing']}** (limit {MAX_MISSING}). "
             f"Internship candidates seen: **{s['current']}**. "
             f"Listings with description text (250+ characters): **{s.get('descriptions', 0)}**.",
             '', f"{s['mirrored']} company checks used [Stapply](https://data.stapply.ai/sources) "
             f"public snapshots. Another {s['shared']} checked the successor or parent board for "
             'explicit title matches, not a separate feed. Unlabelled team openings may be missed.', '',
             '## Coverage gaps', '', '| Company | Tier | Reason |', '|---|---|---|']
    for c in sorted(data['companies'], key=lambda x: (not x['priority'], x['name'].lower())):
        if c['issues']:
            lines.append(f"| [{c['name']}]({c['careerUrl']}) | {c['tier']} | {'; '.join(c['issues'])} |")
    lines.extend(['', '## Company checks', '',
                  'Rows are before internship filtering. Shared counts refer to the parent board.',
                  '', '| Company | Tier | Public source | Rows | Candidates | Result |', '|---|---|---|---:|---:|---|'])
    for c in data['companies']:
        status = 'Passed' if not c['issues'] else 'Partial' if c['count'] else 'Unverified'
        boards = ', '.join(c['boards']) or 'Careers page only'
        if c['via']:
            boards = f"[{c['via']}]({c['evidence']}) (shared): " + boards
        elif 'nasa:pathways' in c['boards']:
            boards = f"[Pathways employment]({c['evidence']}) via USAJOBS; excludes OSTEM projects"
        elif 'ashby:openevidence' in c['mirrors']:
            boards += ' (empty status corroborated by Stapply and [FreshRoles](https://freshroles.io/companies/openevidence))'
        for name, timestamp in c['mirrors'].items():
            status += f' via {name} ({timestamp})'
        if c['fallback']:
            status += f" after {c['fallback']}"
        lines.append(f"| [{c['name']}]({c['careerUrl']}) | {c['tier']} | {boards} | {c['count']} | {c['candidates']} | {status} |")
    return '\n'.join(lines) + '\n'


def check(data, now):
    stats = data['stats']
    return (data['version'] == 1 and data['generatedAt'][:10] == now[:10]
            and stats['companies'] >= MIN_COMPANIES and stats['missing'] <= MAX_MISSING
            and not stats['priorityMissing'] and stats['current'] > 0)


def utc():
    return datetime.now(timezone.utc).isoformat(timespec='seconds')


def publish(companies, sources, results, output, previous):
    prior = json.loads(previous.read_text(encoding='utf-8')) if previous else {}
    if previous and (prior.get('version') != 1 or not isinstance(prior.get('jobs'), list)):
        raise ValueError('invalid previous snapshot')
    data = build(companies, sources, results, prior, utc())
    print(data['stats'])
    output.mkdir(parents=True, exist_ok=True)
    (output / 'snapshot.json').write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')),
                                          encoding='utf-8')
    (output / 'coverage.md').write_text(report(data), encoding='utf-8')
    return 0 if check(data, utc()) else 2
