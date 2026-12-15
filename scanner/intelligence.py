"""Analyze the supplied JD in memory. Only bounded, structured signals enter the feed."""
from datetime import date
import re

from education import normalize
from eligibility import review_hints

MONTHS = ('january', 'february', 'march', 'april', 'may', 'june', 'july', 'august',
          'september', 'october', 'november', 'december')
MONTH = '(?:' + '|'.join(MONTHS + tuple(m[:3] for m in MONTHS) + ('sept',)) + r')\.?'
YEAR = r'20[2-4]\d'
DATE = re.compile(rf'\b({MONTH})\s+(\d{{1,2}})(?:st|nd|rd|th)?[ ,]+({YEAR})\b')
SEASONS = {'summer': 'Summer', 'ete': 'Summer', 'fall': 'Fall', 'autumn': 'Fall',
           'automne': 'Fall', 'spring': 'Spring', 'winter': 'Winter', 'hiver': 'Winter'}
SEASON = '(?:' + '|'.join(SEASONS) + ')'
TERM = re.compile(rf'\b(?:({SEASON})(?:\s+(?:of|term|internships?|semester|co-op|in))?[ ,/-]*({YEAR})'
                  rf'|({YEAR})[ ,/-]*({SEASON}))\b')
CALENDAR = re.compile(rf'\b({MONTH})(?:\s+\d{{1,2}}(?:st|nd|rd|th)?)?[ ,]+({YEAR})\b')
GRAD = re.compile(r'\b(?:grad(?:uation|uating|uate)?(?: year| date)?|class of|degree completion)\b')
START = re.compile(r'\b(?:start(?:s|ing| date)?|begin(?:s|ning)?|commenc\w*|join us|internship dates?|available (?:to work |for )?from|work term|program dates?|duration)\b')
IGNORE = re.compile(r'\b(?:extend\w*|extension|continu\w*|end(?:s|ing)?|until|through|after|deadline|return\w* to school|apply by|before)\b')


def month_number(month):
    return next(i for i, m in enumerate(MONTHS, 1) if month[:3] == m[:3])


def iso(value):
    value = normalize(str(value or ''))
    m = DATE.search(value)
    try:
        if m:
            return date(int(m[3]), month_number(m[1]), int(m[2])).isoformat()
        return date.fromisoformat(value[:10]).isoformat()
    except ValueError:
        return None


def term_signals(title, text):
    # Never pair a season with a year elsewhere in the title (Fall 2026 / Winter 2027).
    title_terms, starts, mentions = set(), set(), set()
    months, grad_windows = {}, set()
    for is_title, line in [(True, title)] + [(False, s) for s in re.split(r'[\n;!?]|(?<=[a-z]{2})\.\s', text)]:
        line = normalize(line)
        if not line:
            continue
        line = re.sub(rf'\b({SEASON})\s*(?:/|or|and|&)\s*({SEASON})\s+({YEAR})\b',
                      r'\1 \3 / \2 \3', line)
        for g in GRAD.finditer(line):
            tail = line[g.end():g.end()+110]
            window = list(CALENDAR.finditer(tail))
            if len(window) == 2 and re.fullmatch(r'\s*(?:to|and|through|[-–—])\s*', tail[window[0].end():window[1].start()]):
                grad_windows.add(tuple(f'{d[2]}-{month_number(d[1]):02}' for d in window))
        for m in TERM.finditer(line):
            prefix = line[max(0, m.start()-90):m.start()]
            suffix = line[m.end():m.end()+30]
            if GRAD.search(prefix) or IGNORE.search(prefix[-50:]) or re.match(r'\s+grad(?:s|uat\w*)?\b', suffix):
                continue
            term = SEASONS[m[1] or m[4]] + ' ' + (m[2] or m[3])
            if is_title:
                title_terms.add(term)
            elif START.search(prefix):
                starts.add(term)
            elif re.search(r'\b(?:intern\w*|co-op|opportunit\w*|term|program|position|placement|during|work|available|for)\b',
                           prefix + ' ' + suffix):
                mentions.add(term)
        for m in CALENDAR.finditer(line):
            prefix = line[max(0, m.start()-85):m.start()]
            if GRAD.search(prefix) or IGNORE.search(prefix) or (re.search(r'(?:\bto|[-–—])\s*$', prefix) and re.search(YEAR, prefix)):
                continue
            if re.search(r'\b(?:between|from)\b', prefix) and re.search(YEAR, prefix) and re.search(r'\band\s*$', prefix):
                continue
            if not is_title and not START.search(prefix) and not re.search(r'\b(?:internship|co-op) (?:from|in)\s*$', prefix):
                continue
            n = month_number(m[1])
            season = 'Winter' if n <= 2 else 'Spring' if n <= 4 else 'Summer' if n <= 8 else 'Fall'
            months[f'{m[2]}-{n:02}'] = season + ' ' + m[2]
            starts.add(season + ' ' + m[2])
    # "Summer Software Engineering Intern - 2027": only one possible pairing.
    if not title_terms and not GRAD.search(title) and not IGNORE.search(title):
        seasons = re.findall(rf'\b{SEASON}\b', title)
        years = re.findall(rf'\b{YEAR}\b', title)
        if len(seasons) == len(years) == 1:
            title_terms.add(SEASONS[seasons[0]] + ' ' + years[0])
    result = {}
    if starts or title_terms or mentions:
        # A single-title cohort can share boilerplate listing every season at the company.
        chosen = starts & title_terms if title_terms & starts and len(starts) > 1 else starts or title_terms or mentions
        result.update(terms=sorted(chosen)[:6],
                      termSource='start' if starts else 'title' if title_terms else 'description')
    if months:
        result['starts'] = sorted(m for m, t in months.items() if t in result['terms'])[:6]
    if title_terms and starts and starts.isdisjoint(title_terms):
        result['termConflict'] = True
    if len(grad_windows) == 1:
        lo, hi = grad_windows.pop()
        if lo <= hi:
            result['graduation'] = [lo, hi]
    return result


SKILLS = {
    'C++': r'c\+\+(?:\d+)?', 'C#': 'c#', 'C': r'c(?=[ /,]+(?:programming|or c\+\+|c\+\+))',
    'Java': 'java', 'Python': r'python[23]?', 'JavaScript': 'javascript', 'TypeScript': 'typescript',
    'Go': 'golang|go programming', 'Rust': 'rust', 'Scala': 'scala', 'Swift': 'swift',
    'Kotlin': 'kotlin', 'Ruby': 'ruby', 'R': 'r programming|r(?=, (?:python|sql))',
    'React': r'react(?:\.?js)?', 'Node.js': r'node\.?js', 'Spring Boot': 'spring boot',
    'GraphQL': 'graphql', 'REST': 'restful|rest apis?', 'FastAPI': 'fastapi',
    'SQL': 'sql', 'PostgreSQL': 'postgres(?:ql)?', 'NoSQL': 'nosql', 'MongoDB': 'mongodb',
    'Spark': 'spark|pyspark', 'Snowflake': 'snowflake', 'Kafka': 'kafka', 'dbt': 'dbt',
    'AWS': 'aws|amazon web services', 'Azure': 'azure', 'GCP': 'gcp|google cloud',
    'Kubernetes': 'kubernetes|k8s', 'Docker': 'docker', 'Terraform': 'terraform',
    'Git': 'git|github', 'CI/CD': 'ci/cd|continuous integration', 'Linux': 'linux',
    'Distributed systems': 'distributed systems?', 'Microservices': 'microservices?',
    'CUDA': 'cuda', 'OpenGL': 'opengl', 'PyTorch': 'pytorch', 'TensorFlow': 'tensorflow',
    'ML': 'ml|machine learning', 'LLMs': 'llms?|large language models?', 'NLP': 'nlp|natural language processing',
    'Computer vision': 'computer vision', 'Pandas': 'pandas', 'NumPy': 'numpy', 'Airflow': 'airflow',
}
SKILL_PATTERN = re.compile(r'(?<![\w])(?:' + '|'.join('(?P<s%d>%s)' % (i, p) for i, p in enumerate(SKILLS.values())) + r')(?![\w])')
SKILL_NAMES = tuple(SKILLS)
NO_SPONSOR = re.compile(
    r'\b(?:no (?:visa |employment |immigration )?sponsorship(?: is)? (?:available|provided|offered)|'
    r'(?:without (?:the need for |requiring )?(?:any |current or future |visa |employment |immigration |employer )*sponsorship|'
    r'(?:cannot|unable to|will not|do not|does not|not able to|not eligible for|not available for|not offer|not provide|not require)\b'
    r'[^.;]{0,55}\bsponsor(?:ship)?\b)|(?:visa |immigration )?sponsorship (?:is |will be )?not (?:available|offered|provided))')
SPONSOR = re.compile(r'\b(?:(?:visa|immigration) sponsorship (?:is |will be )?(?:available|provided|offered)|'
                     r'(?:we (?:can|will|do) (?:offer|provide)|we (?:offer|provide)) (?:visa|immigration) sponsorship)\b')
DEADLINE = re.compile(rf'\b(?:application deadline|applications? (?:close|due)|apply by|closing date|last day to apply|submit (?:your )?application by)\b'
                      rf'[:\s\-\w,]{{0,30}}?({MONTH}\s+\d{{1,2}}(?:st|nd|rd|th)?[ ,]+{YEAR}|{YEAR}-\d\d-\d\d)')
CAP = re.compile(r'\b(?:apply (?:only )?to (?:a maximum of |up to |no more than |only )|limit(?:ed)? (?:your applications )?to )'
                 r'(one|two|three|four|five|[1-9]) (?:internship )?(?:roles?|jobs?|positions?|applications?|postings?)\b')


def analyze(job, plain):
    title, body = normalize(job.title), normalize(plain)
    text = title + ' ' + body
    data = term_signals(title, plain)
    data['source'] = 'description' if len(body) >= 250 else 'partial' if body else 'title'
    data['skills'] = sorted({SKILL_NAMES[int(m.lastgroup[1:])] for m in SKILL_PATTERN.finditer(text)})
    denied, offered = NO_SPONSOR.search(body), SPONSOR.search(body)
    if denied and not offered and not re.search(r'\b(?:unless|except|exemption|may (?:offer|provide|be eligible for))\b', body[max(0, denied.start()-60):denied.end()+100]):
        data['sponsorship'] = 'no'
    elif offered and not denied:
        data['sponsorship'] = 'yes'
    elif denied or re.search(r'\b(?:sponsorship|work authori[sz]ation|immigration|visa|work permit|right to work|authori[sz]ed to work)\b', body):
        data['sponsorship'] = 'check'
    flags = {
        'usCitizen': r'(?:must be (?:a )?u\.?s\.? citizens?\b(?!\s*(?:or|/|,))|u\.?s\.? citizenship (?:is )?required|u\.?s\.? citizens only)',
        'clearance': r'\b(?:security clearance|export control|itar|u\.?s\.? persons? (?:only|required))\b',
        'returnStudent': r'\b(?:return(?:ing)? to (?:school|university|studies)|semester remaining)\b',
        'coOp': r'\b(?:must be|are required to be) (?:registered|enrolled) in (?:an? )?(?:recognized )?co[ -]?op\b',
        'localSchool': r'\b(?:enrolled|studying|attending)[^.]{0,50}(?:u\.?s\.?[- ]based|canadian|in (?:the )?(?:united states|u\.?s\.|canada))\b',
        'conversion': r'\b(?:return internship|return(?:ing)? interns? only|intern conversion|conversion only|former interns? only|high school intern|new grad(?:uate)? (?:software|engineer))\b',
    }
    data['flags'] = [name for name, pattern in flags.items() if re.search(pattern, title if name == 'conversion' else text)]
    hints = review_hints(plain)
    if hints:
        data['modelReview'] = hints
    caps = CAP.search(body)
    if caps:
        data['cap'] = int(caps[1]) if caps[1].isdigit() else 'one two three four five'.split().index(caps[1]) + 1
    deadline = DEADLINE.search(body)
    for key, value in [('posted', iso(job.posted)), ('deadline', iso(job.deadline) or iso(deadline[1] if deadline else ''))]:
        if value:
            data[key] = value
    return data
