"""Public listing validation, requests and pagination."""
import re
import time
from dataclasses import dataclass, field
from urllib.parse import urlsplit

import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

STUDENT = re.compile(
    r'\b(?:intern(?:s|ships?)?|co[- ]?op(?:s|erative education)?|working student|student'
    r'|summer (?:analyst|associate)|placement student|stagiaire|praktik\w*|werkstudent\w*)\b'
    r'|^stage\s*[-:–]|^stage (?:en|de|ingénieur)\b'
    r'|实习|實習|インターン|인턴', re.I)


@dataclass(frozen=True)
class Job:
    id: str
    title: str
    location: str
    url: str
    description: str | None = field(default=None, repr=False, compare=False, kw_only=True)
    posted: str | None = field(default=None, compare=False, kw_only=True)
    deadline: str | None = field(default=None, compare=False, kw_only=True)

    def __post_init__(self):
        p = urlsplit(self.url)
        if (not isinstance(self.location, str) or not isinstance(self.id, str)
                or not self.id or self.id == 'None' or not self.title.strip() or p.scheme != 'https'
                or not p.hostname or p.username is not None or '\\' in self.url):
            raise ValueError('invalid job')


class Incomplete(Exception):
    def __init__(self, reason, rows=()):
        self.rows = list(rows)
        super().__init__(reason)


class Client:
    def __init__(self):
        self.session = requests.Session()
        self.session.headers['User-Agent'] = 'InternRadar/1.0 (+https://github.com/Samecho/job-board)'
        retry = Retry(total=2, backoff_factor=1, status_forcelist=(500, 502, 503, 504),
                      allowed_methods=('GET', 'POST'), respect_retry_after_header=False)
        self.session.mount('https://', HTTPAdapter(max_retries=retry))
        self.last = 0

    def __call__(self, url, *, params=None, body=None, html=False):
        # One client per board, including pagination. Shared ATS hosts also have a concurrency cap.
        time.sleep(max(0, self.last + 0.45 - time.monotonic()))
        res = self.session.request('GET' if body is None else 'POST', url, params=params,
                                   json=body, timeout=(6, 22))
        self.last = time.monotonic()
        res.raise_for_status()
        if res.status_code != 200:
            if res.status_code == 302 and '<title>Unplanned Outage</title>' in res.text:
                raise ValueError('employer portal reports an unplanned outage')
            raise ValueError('unexpected HTTP status')
        if html:
            return res.text
        return res.json()


def paged(fetch, limit, *, max_pages=600):
    rows = {}
    expected = None
    offset = 0
    try:
        for _ in range(max_pages):
            total, batch = fetch(offset, limit)
            if expected is None:
                if not isinstance(total, int) or total < 0:
                    raise ValueError('missing total')
                expected = total
            elif total not in (None, 0, expected):
                raise ValueError('total changed')
            before = len(rows)
            for item in batch:
                rows[item.id] = item
            offset += len(batch)
            if (len(rows) == before and batch) or (offset >= expected and len(rows) != offset):
                raise ValueError('overlapping pages')
            if len(rows) == expected:
                return list(rows.values())
            if not batch or len(rows) > expected:
                raise ValueError('count mismatch')
        raise ValueError('pagination limit')
    except Incomplete as exc:
        raise Incomplete(str(exc), [*rows.values(), *exc.rows]) from exc
    except Exception as exc:
        raise Incomplete(error_text(exc), rows.values()) from exc


def error_text(exc):
    if isinstance(exc, requests.HTTPError):
        return f'HTTP {exc.response.status_code}'
    if isinstance(exc, (Incomplete, KeyError)) or type(exc) is ValueError:
        return str(exc)[:80]
    return type(exc).__name__


def unique(rows, total=None):
    if not isinstance(rows, list) or len({x.id for x in rows}) != len(rows):
        raise Incomplete('invalid or duplicate results')
    if total is not None and len(rows) != total:
        raise Incomplete('count mismatch', rows)
    return rows
