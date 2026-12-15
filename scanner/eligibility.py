"""Local similarity model for triage only. It cannot authorize or reject an applicant."""
from collections import Counter
from math import log, sqrt
import re

# Short public-language prototypes, including negatives. No applicant data or network calls.
EXAMPLES = {
    'workPermit': (
        'Applicants are expected to secure their own employment authorization prior to joining',
        'Applicants must have an unrestricted right to work for any employer',
        'The role is open only to candidates with existing permission to work in the country',
        'The successful applicant must maintain independent employment eligibility throughout the program',
        'We are unable to assist with obtaining immigration documentation for this position',
        'Applicants are responsible for obtaining their own work permits',
        'Candidates cannot require employer assistance for immigration purposes',
        'We consider candidates who are legally entitled to work in the country of employment',
        'Candidates must have permanent authorization to work in the United States',
    ),
    'studentRule': (
        'Applicants must be enrolled in a local university throughout the placement',
        'The internship must be a mandatory part of your degree program',
        'This opportunity is only available to students at participating universities',
        'The work term must be a graduation requirement of your academic program',
        'This program is restricted to students attending universities in the United States',
        'Candidates must be registered at a US institution',
        'Candidates must be in their final year of study',
    ),
    'other': (
        'We are an equal opportunity employer and consider all qualified applicants',
        'We do not discriminate based on national origin or citizenship status',
        'You must be able to work in a team environment',
        'You will implement identity and access management and authorization for applications',
        'We support immigration and provide assistance with work permits',
        'We encourage students to apply for this position',
        'Must be currently enrolled in a university degree program',
        'Candidates must be pursuing a degree in computer science or a related field',
    ),
}


def features(sentence):
    words = re.findall(r'[a-z]+', sentence.lower())
    return Counter(words + [a + ' ' + b for a, b in zip(words, words[1:])])


def train():
    rows = [(label, features(s)) for label, samples in EXAMPLES.items() for s in samples]
    counts = Counter(t for _, row in rows for t in row)
    weights = {t: 1 + log((1 + len(rows)) / (1 + n)) for t, n in counts.items()}

    def vector(row):
        values = {t: n * weights.get(t, 2) for t, n in row.items()}
        norm = sqrt(sum(v*v for v in values.values())) or 1
        return {t: v/norm for t, v in values.items()}

    prototypes = [(label, vector(row)) for label, row in rows]

    def classify(sentence):
        v = vector(features(sentence))
        scores = [(sum(w * v.get(k, 0) for k, w in ref.items()), label) for label, ref in prototypes]
        best, label = max(scores)
        # Similarity, not a probability. Abstain on weak or competing evidence.
        if label != 'other' and best >= .46 and best - max(s for s, l in scores if l != label) >= .10:
            return label
        return None
    return classify


classify = train()


def review_hints(text):
    hints = set()
    for line in re.split(r'\n|[!?;]|(?<=[a-z]{2})\.\s', text.lower()):
        if re.search(r'authori[sz]|permit|permission|immigration|entitled|right to work|eligibility|universit|institution|graduation requirement|mandatory part|year of study', line):
            label = classify(line[:500])
            if label:
                hints.add(label)
    return sorted(hints)
