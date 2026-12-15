"""Conservative degree signals for internship listings, not an eligibility decision."""
import re
import unicodedata
from html import unescape

from bs4 import BeautifulSoup, ParserRejectedMarkup


DEGREES = {
    'bachelor': re.compile(
        r"\b(?:bachelor(?:'s|s)?|undergrad(?:uate)?s?|baccalaureat|b\.?\s?sc?|b\.?\s?eng|b\.?\s?tech)\b"
        r"|\b(?:b\.a|ba)(?=\s*(?:/|degree\b|in\b))|本科|学士|學士"),
    'master': re.compile(
        r"\b(?:master(?:'s|s)?(?![ -](?:data|plan|planning|schedule|class|of ceremonies)\b)"
        r"|m\.?\s?sc?|m\.?\s?eng|m\.?\s?tech|mba|maitrise)\b(?!\.?\s+(?:office|excel|word|teams|sql|project|powerpoint)\b)"
        r"|硕士|碩士"),
    'phd': re.compile(r"\b(?:ph\.?\s?d|doctoral|doctorate|doctorat|dphil)\b|博士(?!后|後)"),
}
CS_MAJOR = re.compile(
    r"\b(?:computer science|computing science|computer engineering|software engineering|computer systems engineering"
    r"|informatique|genie logiciel|genie informatique)\b|计算机科学|計算機科學")
STUDY = re.compile(
    r"\b(?:pursu\w*|enrol\w*|studying|degrees?|working towards?|completing|currently in|in pursuit"
    r"|major(?:s|ing)? in|field of study|education|formation|etudiant\w*|inscrit\w*)\b|在读|在讀")
PREFERRED = re.compile(
    r"\b(?:preferred qualifications|nice to have|bonus points|ways to stand out|what makes you stand out|"
    r"desirable qualifications|bonus qualifications|additional assets)\b")
REQUIRED = re.compile(r"\b(?:(?:minimum|basic|required) qualifications|requirements|what we need to see)\b")
PREFERENCE = re.compile(r"\b(?:preferred|a plus|is an asset|nice to have)\b")


def normalize(text):
    text = unicodedata.normalize('NFKD', text.lower().replace('’', "'"))
    text = ''.join(c for c in text if not unicodedata.combining(c))
    return re.sub(r'\s+', ' ', text).strip()


def levels(text):
    text = re.sub(r'\b(?:scrum[ -]master|post[ -]?(?:doctoral|ph\.?d))\b', ' ', text)
    return [name for name, pattern in DEGREES.items() if pattern.search(text)]


def plain_text(description):
    text = unescape(description[:100000])
    if re.search(r'<(?:p|br|div|li|span|strong|ul|h\d)\b', text, re.I):
        try:
            html = BeautifulSoup(text, 'html.parser')
        except ParserRejectedMarkup:
            return ''  # Optional description markup must not invalidate the entire board.
        for node in html.find_all(['li', 'p', 'br', 'h2', 'h3', 'h4']):
            node.insert_after('\n')
        text = html.get_text(' ')
    return text


def study_lines(text):
    optional = False
    for line in re.split(r'\n|(?<=[a-z]{2}[.!?])\s+(?=[A-Z])', text):
        line = normalize(line)
        if not line:
            continue
        if REQUIRED.search(line):
            optional = False
        if PREFERRED.search(line):
            line = PREFERRED.split(line, 1)[0]
            optional = True
        elif optional:
            continue
        if not STUDY.search(line) and not re.search(r'\b(?:students?|candidates?|program(?:me)?s?)\b', line):
            continue
        # A completed prerequisite or a preference is not the student's current program.
        if PREFERENCE.search(line):
            line = re.split(r'[;,]|\s+-\s+', line)[0]
            if PREFERENCE.search(line):
                continue
        pursuing = re.search(r'\b(?:pursuing|enrolled in|working towards?|studying for)\b', line)
        if pursuing and re.search(r'\b(?:completed|earned|hold\w*|graduated)\b', line[:pursuing.start()]):
            line = line[pursuing.start():]
        elif re.search(r'\b(?:completed|earned|holds?|already have)\b', line) and not pursuing:
            continue
        yield line


def education_tags(title, description='', *, plain=False):
    """Prefer the specific posting title over generic campus program boilerplate."""
    explicit = levels(normalize(title))
    found = set()
    tags = {}
    if isinstance(description, str) and description:
        for line in study_lines(description if plain else plain_text(description)):
            studying = STUDY.search(line)
            if CS_MAJOR.search(line) and (studying or re.search(r'\b(?:students?|majors?)\b', line)):
                tags['csMajor'] = True
            if not explicit:
                if studying:
                    found.update(levels(line))
                else:
                    # "PhD students" qualifies; "students work alongside PhD researchers" does not.
                    for name, pattern in DEGREES.items():
                        if any(re.match(r"\.?\s+(?:students?|candidates?|program(?:me)?s?)\b", line[m.end():])
                               for m in pattern.finditer(line)):
                            found.add(name)
    if explicit or found:
        tags.update(degrees=explicit or [name for name in DEGREES if name in found],
                    degreeSource='title' if explicit else 'description')
    return tags
