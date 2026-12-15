import unittest
from common import Job
from scan import listing


def signals(title='SWE Intern', text='', **kw):
    job = Job('23', title, 'Toronto', 'https://example.com/jobs/23', description=text, **kw)
    return listing(job)['analysis']


class TestIntelligence(unittest.TestCase):
    def test_no_cross_year_or_graduation(self):
        self.assertEqual(signals('Intern, Fall 2026 / Winter 2027')['terms'], ['Fall 2026', 'Winter 2027'])
        self.assertNotIn('terms', signals('Intern (Grad Year: Spring 2028)'))
        self.assertNotIn('terms', signals('FY27 Intern', 'Candidates graduating in Summer 2027.'))
        self.assertNotIn('terms', signals('Summer Intern', 'Apply by May 1, 2027.'))
        self.assertEqual(signals('Stage été 2027')['terms'], ['Summer 2027'])
        self.assertEqual(signals('Summer/Fall 2027 Intern')['terms'], ['Fall 2027', 'Summer 2027'])

    def test_start_not_extension(self):
        s = signals(text='Expected to start around January 2027 and continue through Summer 2027 if available.')
        self.assertEqual(s['terms'], ['Winter 2027'])
        self.assertEqual(s['starts'], ['2027-01'])
        s = signals(text='Internship dates: June 7, 2027 - September 3, 2027')
        self.assertEqual(s['terms'], ['Summer 2027'])
        self.assertTrue(signals('Summer 2027 Intern', 'Start date: October 2027')['termConflict'])

    def test_jd(self):
        s = signals(text='&lt;p&gt;Internship opportunity for Summer 2027 with C++ and JavaScript.&lt;/p&gt;\n'
                    'Expected graduation between April 2028 and January 2029.\n'
                    'Apply by December 21st, 2026. Apply to up to two roles.', posted='2026-12-01T20:00:00Z')
        self.assertEqual(s['terms'], ['Summer 2027'])
        self.assertEqual(s['graduation'], ['2028-04', '2029-01'])
        self.assertEqual(s['skills'], ['C++', 'JavaScript'])
        self.assertEqual(s['deadline'], '2026-12-21')
        self.assertEqual(s['posted'], '2026-12-01')
        self.assertEqual(s['cap'], 2)
        self.assertNotIn('deadline', signals(deadline='2027-02-31'))

    def test_sponsorship(self):
        self.assertEqual(signals(text='We are unable to provide visa sponsorship.')['sponsorship'], 'no')
        self.assertEqual(signals(text='Visa sponsorship is available.')['sponsorship'], 'yes')
        self.assertEqual(signals(text='Visa sponsorship is available. Other groups do not sponsor.')['sponsorship'], 'check')
        self.assertEqual(signals(text='Visa sponsorship is not available unless otherwise noted.')['sponsorship'], 'check')
        self.assertEqual(signals(text='Must be authorized to work in the U.S.')['sponsorship'], 'check')
        self.assertNotIn('usCitizen', signals(text='Must be a US citizen or permanent resident.')['flags'])

    def test_model_abstains_and_cannot_veto(self):
        hint = signals(text='Applicants must have an unrestricted right to work for this employer in Canada.')
        self.assertIn('workPermit', hint['modelReview'])
        self.assertNotEqual(hint.get('sponsorship'), 'no')
        self.assertIn('studentRule', signals(text='This role is only available to students at participating universities.')['modelReview'])
        self.assertNotIn('modelReview', signals(text='Build authorization services. An equal opportunity employer.'))
        self.assertNotIn('modelReview', signals(text='Currently enrolled in a university degree program.'))
        self.assertEqual(signals()['source'], 'title')
