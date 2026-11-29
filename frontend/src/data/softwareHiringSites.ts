export interface SoftwareHiringEvidence {
  locations: { city: string; country: string }[];
  source: string;
  label?: string;
  description: string;
  checked: string;
  audit?: { source: string; label: string; description: string };
}

export const NO_CANADA_SWE_MATCH_AUDITS: Record<string, { source: string; label: string; description: string }> = {
  OpenAI: {
    source: "https://api.ashbyhq.com/posting-api/job-board/openai",
    label: "Canada board audit: no direct SWE match",
    description: "2026-11-16: among 838 public Ashby postings, six had a Canadian city or province in primary or secondary location fields; none had a direct SWE title. This does not rule out other titles, unlisted roles, other boards or remote eligibility expressed elsewhere.",
  },
  "Jane Street": {
    source: "https://www.janestreet.com/join-jane-street/open-roles/?type=students-and-new-grads",
    label: "Canada board audit: no Canadian location listed",
    description: "2026-11-16: student and experienced job-board location selectors listed New York, Hong Kong, London, Singapore, Chicago and Austin, with no Canadian or remote location option. This does not rule out unlisted recruiting or Canadians applying abroad.",
  },
};

// A source establishes a recruiting location, not an exhaustive office list or a current vacancy.
export const SOFTWARE_HIRING_SITES: Record<string, SoftwareHiringEvidence[]> = {
  CTGT: [{
    locations: [{ city: "San Francisco", country: "United States" }],
    source: "https://jobs.ashbyhq.com/ctgt/f657c2f5-125e-42b6-a68a-646bbea3d155",
    description: "On-site software engineering internship on the AI policy and evaluation platform.",
    checked: "2026-11-29",
  }],
  Circleback: [{
    locations: [{ city: "San Francisco", country: "United States" }],
    source: "https://jobs.ashbyhq.com/circleback/2bb6be67-d1a8-42f7-bb1b-64ee36bf613f",
    description: "On-site software engineering internship on meeting search and automation products.",
    checked: "2026-11-29",
  }],
  Pylon: [{
    locations: [{ city: "San Francisco", country: "United States" }],
    source: "https://jobs.ashbyhq.com/pylon-labs/fcea8b52-81f1-4b0c-b575-d7b180faec4d",
    description: "Software engineering internship on the B2B customer support platform.",
    checked: "2026-11-29",
  }],
  Viam: [{
    locations: [{ city: "New York", country: "United States" }],
    source: "https://job-boards.greenhouse.io/viamrobotics/jobs/6185046004",
    description: "On-site software engineering internship for robotics and cloud platform development.",
    checked: "2026-11-29",
  }],
  Patreon: [{
    locations: [{ city: "San Francisco", country: "United States" }, { city: "New York", country: "United States" }],
    source: "https://jobs.ashbyhq.com/patreon/71f644bc-0873-4d62-a599-bd64405d6587",
    description: "The Summer 2027 software engineering internship lists these two hybrid locations.",
    checked: "2026-11-29",
  }],
  "Canadian National Railway": [{
    locations: [{ city: "Montreal", country: "Canada" }],
    source: "https://careers.cn.ca/job/Intern-Stage-Software-Engineering-Developer-D%C3%A9veloppeur-en-g%C3%A9nie-logiciel/1616-en_US",
    description: "Montreal Summer 2027 Software Engineering Developer internship (1616) in CN's Technology division.",
    checked: "2026-11-29",
  }, {
    locations: [{ city: "Montreal", country: "Canada" }],
    source: "https://careers.cn.ca/job/Intern-Stage-Onboard-and-Network-Developer-D%C3%A9veloppeur-de-syst%C3%A8mes-de-bord-et-de-r%C3%A9seau/1626-en_US",
    description: "Montreal Summer 2027 Onboard and Network Developer internship (1626) covers embedded and network software.",
    checked: "2026-11-29",
  }],
  Genesys: [{
    locations: [{ city: "Toronto", country: "Canada" }],
    source: "https://genesys.wd1.myworkdayjobs.com/2_Genesys_Jobs/job/Toronto-Canada/Intern_JR113162",
    description: "Toronto software co-op JR113162 recruits for cloud product development, API/data services and test automation.",
    checked: "2026-11-26",
  }],
  Tecsys: [{
    locations: [{ city: "Montreal", country: "Canada" }],
    source: "https://apply.workable.com/tecsys/j/B6D2B7128A",
    description: "Montreal hybrid developer internship B6D2B7128A for internal automation tooling. The Tecsys careers board also lists Montreal product engineering jobs.",
    checked: "2026-11-26",
  }],
  "Dawson Partners": [{
    locations: [{ city: "Toronto", country: "Canada" }],
    source: "https://dawsonpartners.bamboohr.com/careers/57",
    description: "Summer 2027 Software Developer Intern with the Toronto Technology & Data team, building production software for investment workflows.",
    checked: "2026-11-26",
  }],
  Disney: [{
    locations: [
      { city: "Vancouver", country: "Canada" },
    ],
    source: "https://www.disneycareers.com/es/trabajo/vancouver/software-engineer-intern-pipeline-infrastructure/391/102485178400",
    description: "Software Engineer Intern, Pipeline Infrastructure at Walt Disney Animation Studios.",
    checked: "2026-11-18",
  }, {
    locations: [{ city: "Glendale", country: "United States" }],
    source: "https://www.disneycareers.com/en/job/glendale/product-and-technology-software-engineering-intern-summer-2027/391/102343795584",
    description: "Product and Technology Software Engineering Intern.",
    checked: "2026-11-18",
  }],
  Manulife: [{
    locations: [{ city: "Toronto", country: "Canada" }],
    source: "https://careers.manulife.com/global/en/job/JR26101403/Full-Stack-Software-Engineer",
    description: "Full Stack Software Engineer, Finance Solution Delivery.",
    checked: "2026-11-18",
  }, {
    locations: [
      { city: "Waterloo", country: "Canada" },
      { city: "Boston", country: "United States" },
    ],
    source: "https://careers.manulife.com/global/en/new-graduate",
    description: "Technology new-grad program sites for software engineering rotations.",
    checked: "2026-11-18",
  }],
  "Sun Life": [{
    locations: ["Toronto", "North York", "Waterloo"].map(city => ({ city, country: "Canada" })),
    source: "https://sunlife.wd3.myworkdayjobs.com/en-US/Campus/job/Toronto-Ontario/Student--API-Developer--Winter-2027-_JR00127091",
    description: "API Developer co-op listing named all three locations.",
    checked: "2026-11-18",
  }],
  "Intact Financial": [{
    locations: ["Montréal", "St-Hyacinthe"].map(city => ({ city, country: "Canada" })),
    source: "https://careers.intactfc.com/d%C3%A9veloppeur-logiciel-i-4-mois-coop-stagiaire-hiver-2027/job/R155561",
    description: "Software Developer I co-op for full-stack and backend roles in IT and Lab.",
    checked: "2026-11-18",
  }],
  "Birdseye Security Solutions": [{
    locations: [{ city: "Mississauga", country: "Canada" }],
    source: "https://birdseyeaccount.bamboohr.com/careers/287/",
    description: "AI Systems internship in Mississauga.",
    checked: "2026-11-18",
  }],
  "Sakana AI": [{
    locations: [{ city: "Tokyo", country: "Japan" }],
    source: "https://sakana.ai/careers/applied-research-engineer/",
    description: "Applied Research Engineer (Product), with an internship option.",
    checked: "2026-11-18",
  }],
  "Bending Spoons": [{
    locations: [
      { city: "Milan", country: "Italy" },
      { city: "London", country: "United Kingdom" },
      { city: "Madrid", country: "Spain" },
      { city: "Warsaw", country: "Poland" },
    ],
    source: "https://jobs.bendingspoons.com/positions/6abcc9f826f91ee39d3040c4?var=2",
    description: "Software engineer, summer intern recruiting locations.",
    checked: "2026-11-18",
  }],
  NetApp: [{
    locations: ["San Jose", "Morrisville"].map(city => ({ city, country: "United States" })),
    source: "https://careers.netapp.com/en/job/san-jose/intern-software-engineer-systems/27600/103264301616",
    description: "Intern - Software Engineer (Systems).",
    checked: "2026-11-18",
  }],
  MongoDB: [{
    locations: [{ city: "Toronto", country: "Canada" }],
    source: "https://www.mongodb.com/careers/job/?gh_jid=8313374",
    label: "Software job location",
    description: "Toronto is listed on software engineering postings; work arrangements are role-specific.",
    checked: "2026-11-16",
    audit: {
      source: "https://boards-api.greenhouse.io/v1/boards/mongodb/jobs?content=true",
      label: "Canada current jobs audit",
      description: "2026-11-16: screened 391 public-board postings and 21 with Canadian location or office fields. Current SWE jobs include Toronto and province-specific remote options. Other boards, unlisted roles and locations not identified in these fields are not covered.",
    },
  }, {
    locations: ["Alberta (remote)", "British Columbia (remote)", "Manitoba (remote)", "Ontario (remote)", "Quebec (remote)"].map(city => ({ city, country: "Canada" })),
    source: "https://www.mongodb.com/careers/job/?gh_jid=8360715",
    label: "Province-specific remote SWE",
    description: "Remote eligibility varies by role; these province labels combine two software engineering postings and do not imply physical offices.",
    checked: "2026-11-16",
  }],
  RBC: [{
    locations: ["Toronto", "Montreal", "Vancouver", "Halifax", "Calgary"].map(city => ({ city, country: "Canada" })),
    source: "https://jobs.rbc.com/ca/en/amplify",
    label: "Amplify program locations",
    description: "Amplify program developer team locations; the standing program page is not proof that a particular city has an open role now.",
    checked: "2026-11-16",
  }, {
    locations: ["Toronto", "Vancouver", "Calgary"].map(city => ({ city, country: "Canada" })),
    source: "https://jobs.rbc.com/ca/en/search-results?keywords=software",
    label: "Current direct software jobs",
    description: "Cities listed by currently observed direct software-development postings, not all RBC engineering locations.",
    checked: "2026-11-16",
    audit: {
      source: "https://jobs.rbc.com/ca/en/search-results?keywords=developer",
      label: "Canada current jobs audit",
      description: "2026-11-16: reviewed all 136 software and 26 developer worldwide keyword-search results, expanded multi-location cards and deduplicated to 142 jobs. Seventeen direct Canadian SWE jobs listed these three cities. Other titles, French-only results and private recruiting may be missed; indexed and interactive availability sometimes conflicted.",
    },
  }],
  Atlassian: [{
    locations: [{ city: "Vancouver", country: "Canada" }],
    source: "https://www.atlassian.com/company/careers/details/26275",
    description: "Software Engineer Intern, 2027 Canada (hybrid)",
    checked: "2026-11-16",
    audit: {
      source: "https://www.atlassian.com/company/careers/all-jobs",
      label: "2027 SWE internships audit",
      description: "2026-11-16: the public jobs list showed 14 internship postings; the two explicitly SWE-titled postings list Vancouver for Canada and Seattle or San Francisco for the US. The US job detail lists Seattle even though the result card shows San Francisco. Other titles or off-board roles are not covered.",
    },
  }, {
    locations: ["Seattle", "San Francisco"].map(city => ({ city, country: "United States" })),
    source: "https://www.atlassian.com/company/careers/details/26266",
    description: "Software Engineer Intern, 2027 Summer U.S.; hybrid and no work sponsorship",
    checked: "2026-11-16",
  }],
  SOTI: [{
    locations: [{ city: "Mississauga", country: "Canada" }],
    source: "https://soti.wd3.myworkdayjobs.com/en-US/SOTI-Next-Gen/job/Software-Developer-Intern---SOTI-XSight--May-2027-12-Months-_R10611",
    description: "Software Developer Intern, SOTI XSight, May 2027",
    checked: "2026-11-16",
  }],
  Amazon: [{
    locations: ["Vancouver", "Toronto", "Victoria", "Ottawa", "Calgary", "Winnipeg"].map(city => ({ city, country: "Canada" })),
    source: "https://www.amazon.jobs/en-gb/jobs/10553947/software-development-engineer-intern-summer-2027-can",
    label: "2027 SDE intern possible locations",
    description: "Amazon states these possible internship locations are not exhaustive and can change. The posting labels Winnipeg as MN, an apparent province abbreviation error; placement is not guaranteed.",
    checked: "2026-11-16",
    audit: {
      source: "https://www.amazon.jobs/en/search?category%5B%5D=software-development&country=CAN&loc_query=Canada",
      label: "Canada current jobs audit",
      description: "2026-11-16: reviewed all 134 Canada Software Development category jobs over 14 pages and both pages of 11 Student Programs jobs. Three intern-titled SDE jobs were in the former category; the general SDE internship was classified elsewhere. Other categories and remote eligibility were not exhaustively audited.",
    },
  }],
  Shopify: [{
    locations: [
      ...["Montreal", "Ottawa", "Toronto"].map(city => ({ city, country: "Canada" })),
      ...["Bellevue", "New York City"].map(city => ({ city, country: "United States" })),
    ],
    source: "https://internships.shopify.com/",
    description: "Engineering and Data internships: in-person office options",
    checked: "2026-11-16",
    audit: {
      source: "https://internships.shopify.com/",
      label: "Internship program locations audit",
      description: "2026-11-16: Shopify's Engineering & Data internship program explicitly lists Montreal, Ottawa, Toronto, Bellevue and New York City, with at least three in-office days per week. Its separate general SWE roles may be remote; this is not a complete map of all company SWE recruitment.",
    },
  }],
  Databricks: [{
    locations: [
      { city: "Vancouver", country: "Canada" },
      ...["Bellevue", "Mountain View", "San Francisco"].map(city => ({ city, country: "United States" })),
    ],
    source: "https://www.databricks.com/company/careers/university-recruiting---engineering/software-engineering-intern-2027-6865687002",
    description: "Software Engineering Intern (2027)",
    checked: "2026-11-16",
    audit: {
      source: "https://boards-api.greenhouse.io/v1/boards/databricks/jobs?content=true",
      label: "Canada current SWE audit",
      description: "2026-11-16: reviewed 28 Canada-matching listings out of 895 public board jobs, including office fields. Current individual-contributor SWE roles list Vancouver. Snapshot excludes unposted roles and other boards.",
    },
  }, {
    locations: [
      { city: "Aarhus", country: "Denmark" },
      { city: "Amsterdam", country: "Netherlands" },
      { city: "Belgrade", country: "Serbia" },
      { city: "Berlin", country: "Germany" },
      { city: "London", country: "United Kingdom" },
    ],
    source: "https://www.databricks.com/company/careers/open-positions",
    description: "2027 Software Engineering Intern openings on the public board; snapshot 2026-11-16, roles and locations may change",
    checked: "2026-11-16",
  }],
  AMD: [{
    locations: ["Markham", "Vancouver", "Waterloo", "Calgary"].map(city => ({ city, country: "Canada" })),
    source: "https://careers.amd.com/careers-home/jobs?page=1&country=Canada",
    label: "Current software and firmware jobs",
    description: "Locations of identified software, firmware, compiler and ML systems development roles; no internship among the confirmed matches in this search snapshot.",
    checked: "2026-11-16",
    audit: {
      source: "https://careers.amd.com/careers-home/jobs?page=1&country=Canada",
      label: "Canada current jobs audit",
      description: "2026-11-16: screened all 81 Canada-search titles and 24 relevant detail pages; identified 12 development requisitions across these four cities, including one explicitly new-grad role. Country-filter omissions, uninspected descriptions, private programs and other boards remain possible.",
    },
  }],
  Qualcomm: [{
    locations: ["Markham", "Toronto", "Vancouver"].map(city => ({ city, country: "Canada" })),
    source: "https://careers.qualcomm.com/careers?location=Canada",
    label: "Current software and firmware jobs",
    description: "Identified development roles including software, firmware and ML systems internships; hardware design and verification excluded.",
    checked: "2026-11-16",
    audit: {
      source: "https://careers.qualcomm.com/careers?location=Canada",
      label: "Canada current jobs audit",
      description: "2026-11-16: screened 117 distinct Canada-search titles and opened 78 details; identified 35 development roles including 15 internships. US-primary, Ottawa-primary and Vancouver-primary secondary locations were expanded. Other titles, remote jobs omitted by the filter, and private or separate boards remain possible.",
    },
  }, {
    locations: [{ city: "Canada (remote)", country: "Canada" }],
    source: "https://careers.qualcomm.com/careers/job/446720577879",
    label: "Remote ML software job",
    description: "One ML frameworks and performance posting lists Canada remote and Markham; its title and experience requirements conflict about new-grad eligibility.",
    checked: "2026-11-16",
  }],
  Intel: [{
    locations: [{ city: "Toronto", country: "Canada" }],
    source: "https://intel.wd1.myworkdayjobs.com/External/job/Canada-Toronto/Compiler-Engineering-Intern_JR0287934",
    description: "Compiler Engineering Intern JR0287934",
    checked: "2026-11-16",
  }],
  Altera: [{
    locations: [{ city: "Toronto", country: "Canada" }],
    source: "https://altera.wd1.myworkdayjobs.com/en-US/altera/job/Toronto-Ontario-Canada/Software-Intern_R03373",
    description: "Software Intern R03373",
    checked: "2026-11-16",
  }],
  Workday: [{
    locations: [{ city: "Vancouver", country: "Canada" }],
    source: "https://workday.wd5.myworkdayjobs.com/Workday_Early_Career/job/Canada-BC-Vancouver/Software-Development-Engineer-Intern_JR-0110807",
    description: "Software Development Engineer Intern JR-0110807",
    checked: "2026-11-16",
  }],
  Google: [{
    locations: ["Waterloo", "Toronto"].map(city => ({ city, country: "Canada" })),
    source: "https://www.google.com/about/careers/applications/jobs/results/123510626377966278-software-developer-intern-bs-summer-2027",
    description: "Indexed Software Developer Intern, BS, Summer 2027; original posting may have expired",
    checked: "2026-11-16",
  }],
  Lyft: [{
    locations: [
      ...["Montreal", "Toronto"].map(city => ({ city, country: "Canada" })),
      { city: "San Francisco", country: "United States" },
      { city: "Mexico City", country: "Mexico" },
    ],
    source: "https://www.lyft.com/careers/early-talent",
    description: "2027 software engineering intern listings",
    checked: "2026-11-16",
  }],
  Uber: [{
    locations: [{ city: "Toronto", country: "Canada" }],
    source: "https://jobs.uber.com/en/jobs/?location=Toronto&radius=100",
    description: "Indexed 2027 Software Engineering Intern, Canada; listing may have expired",
    checked: "2026-11-16",
  }],
  Autodesk: [{
    locations: [{ city: "Montreal", country: "Canada" }],
    source: "https://jobs.autodesk.com/careers?domain=autodesk.com&hl=en",
    description: "Indexed Intern, Software Developer; listing may change",
    checked: "2026-11-16",
  }],
  Huawei: [{
    locations: ["Edmonton", "Kingston", "Markham", "Montreal", "Ottawa", "Vancouver", "Waterloo"].map(city => ({ city, country: "Canada" })),
    source: "https://huaweicanada.recruitee.com/all-of-our-positions",
    description: "Huawei Technologies Canada current careers board: all listed cities, each with software or software-related roles; other entities and future hiring not covered",
    checked: "2026-11-16",
  }],
  Cohere: [{
    locations: ["Toronto", "Montreal", "Ottawa"].map(city => ({ city, country: "Canada" })),
    source: "https://jobs.ashbyhq.com/cohere/39cab400-c976-41d9-9002-880ac6985b64",
    label: "Hybrid SWE job locations",
    description: "Locations listed for hybrid software roles, not a claim that every city has a Cohere office",
    checked: "2026-11-16",
    audit: {
      source: "https://api.ashbyhq.com/posting-api/job-board/cohere",
      label: "Canada software job audit",
      description: "2026-11-16: all 121 public-board postings checked by software/full-stack/frontend/backend title and primary/secondary locations; 14 of 15 matching titles listed Canada or a Canadian city. Some postings may be talent pools.",
    },
  }, {
    locations: ["Toronto", "Montreal", "Ottawa", "Vancouver", "Canada (remote)"].map(city => ({ city, country: "Canada" })),
    source: "https://jobs.ashbyhq.com/cohere/7133d205-5421-4336-a8e2-6037b5f55073",
    label: "Remote SWE job locations",
    description: "Locations listed for remote software roles; not proof of a physical office or eligibility for every Canadian resident",
    checked: "2026-11-16",
  }],
  Cisco: [{
    locations: ["Calgary", "Halifax", "Kanata", "Montreal", "Ottawa", "Saint-Laurent", "Toronto", "Vancouver"].map(city => ({ city, country: "Canada" })),
    source: "https://careers.cisco.com/global/en/job/2024208/Software-Developer-Full-Stack-Backend-I-Co-op-Canada",
    label: "Potential hybrid co-op locations",
    description: "2024208 lists these alternatives as potential opportunities. The interactive page and server-rendered page disagreed about whether applications were accepted; verify before applying. Kanata is in Ottawa and Saint-Laurent is in Montreal.",
    checked: "2026-11-16",
    audit: {
      source: "https://careers.cisco.com/global/en/search-results?keywords=software&location=Canada",
      label: "Canada current jobs audit",
      description: "2026-11-16: reviewed all 27 Canada-filtered search results across three pages and expanded the relevant location lists; nine software development roles, including potential-opportunity postings. Globally tagged remote and off-board roles may be omitted.",
    },
  }],
  Microsoft: [{
    locations: [{ city: "Vancouver", country: "Canada" }],
    source: "https://apply.careers.microsoft.com/careers/job/1970393557052867?domain=microsoft.com",
    label: "Current SWE job location",
    description: "Canada-filtered search: all ten directly software-development-titled jobs list Vancouver; nine specify one or three in-office days and one is remote. Does not establish remote eligibility across every province.",
    checked: "2026-11-16",
    audit: {
      source: "https://apply.careers.microsoft.com/careers?domain=microsoft.com&location=Canada",
      label: "Canada current jobs audit",
      description: "2026-11-16: reviewed all 60 Canada-filtered job titles across six pages, including eligible remote results, and opened all ten direct software-development matches. All display Vancouver; no SWE internship title appeared. Other titles, unlisted jobs, and remotely eligible jobs omitted by the search remain possible.",
    },
  }],
  Bombardier: [{
    locations: ["Dorval", "Montreal (Saint-Laurent)", "Mississauga"].map(city => ({ city, country: "Canada" })),
    source: "https://jobs.bombardier.com/search/?q=software&locationsearch=&searchResultView=LIST&sortBy=date",
    label: "Current software development jobs",
    description: "Direct software development postings in Dorval, Saint-Laurent and Mississauga; Saint-Laurent is a Montreal borough. Some internships are hybrid, not automatically Canada-wide remote.",
    checked: "2026-11-16",
    audit: {
      source: "https://jobs.bombardier.com/search/?q=developer&locationsearch=&searchResultView=LIST&sortBy=date",
      label: "Canada current jobs audit",
      description: "2026-11-16: reviewed all titles in two date-sorted software and developer searches, 179 and 575 distinct results respectively, and inspected relevant and multi-location details. Results were reconciled against a second pass. Other keywords, descriptions and unlisted jobs may not be covered.",
    },
  }],
  IBM: [{
    locations: ["Bromont", "Markham", "Toronto", "Ottawa"].map(city => ({ city, country: "Canada" })),
    source: "https://www.ibm.com/careers/search?field_keyword_05%5B0%5D=Canada",
    label: "Onsite or hybrid software jobs",
    description: "Cities listed on direct software-development postings: Bromont and Markham/Toronto hybrid, Ottawa onsite. Job-specific details and eligibility vary.",
    checked: "2026-11-16",
    audit: {
      source: "https://www.ibm.com/careers/search?field_keyword_05%5B0%5D=Canada",
      label: "Canada current jobs audit",
      description: "2026-11-16: reviewed all 51 Canada-search titles across two pages and opened 20 relevant or adjacent details. Nine direct software-development roles were found: five remote, three hybrid and one onsite. Other job titles may conceal software duties; unlisted jobs and country-filter omissions are not covered.",
    },
  }, {
    locations: ["Bedford", "Edmonton", "Calgary", "Markham", "Toronto", "Vancouver", "Ottawa", "Montreal"].map(city => ({ city, country: "Canada" })),
    source: "https://careers.ibm.com/en_US/careers/JobDetail?jobId=140643&source=WEB_Search_NA",
    label: "Remote SWE job locations",
    description: "Union of city labels across five remote SWE postings, not proof of physical offices or eligibility everywhere in the province. Check each individual role for its listed locations.",
    checked: "2026-11-16",
  }],
  Stripe: [{
    locations: ["Toronto", "Vancouver"].map(city => ({ city, country: "Canada" })),
    source: "https://stripe.com/jobs/search?gh_jid=8231439",
    label: "Software job locations",
    description: "Canadian locations listed in current software job postings; a summer software internship lists Toronto. A location label alone is not proof of a distinct office.",
    checked: "2026-11-16",
    audit: {
      source: "https://boards-api.greenhouse.io/v1/boards/stripe/jobs?content=true",
      label: "Canada current jobs audit",
      description: "2026-11-16: screened 785 public-board jobs; 73 matched Canadian names in location or office fields. Toronto and Vancouver appear in software roles. Listings and remote conditions change; other boards, undisclosed jobs and remote eligibility without Canadian location text are outside scope.",
    },
  }, {
    locations: [{ city: "Canada (remote)", country: "Canada" }],
    source: "https://stripe.com/careers/listing/backend-engineer-data/7913700",
    label: "Remote SWE eligibility",
    description: "A specific backend role lists remote Canada with conditions; eligibility is not necessarily country-wide for all Stripe jobs.",
    checked: "2026-11-16",
  }],
  DRW: [{
    locations: [{ city: "Montreal", country: "Canada" }],
    source: "https://job-boards.greenhouse.io/drweng/jobs/7991196",
    label: "Documented software internship",
    description: "Software Developer Intern in Montreal. One documented role; not an exhaustive company location list.",
    checked: "2026-11-16",
  }],
  Robinhood: [{
    locations: [{ city: "Toronto", country: "Canada" }],
    source: "https://www.jobs.ca/robinhood/jobs/software-developer-intern-web-summer-2027-toronto-on-f2814cad2f9d",
    label: "Documented software internship",
    description: "Archived Software Developer Intern, Web posting in Toronto; third-party reproduction. Not an exhaustive company location list or proof the role is open.",
    checked: "2026-11-16",
  }],
  "Tower Research Capital": [{
    locations: [{ city: "Montreal", country: "Canada" }],
    source: "https://www.l3vlup.com/tracker/tower-research-capital-stagiaire-en-d-veloppement-de-logiciels-t-2027-software-developer-intern-summer-2027",
    label: "Documented software internship",
    description: "Third-party listing for Software Developer Intern 8212179 in Montreal; not an exhaustive company location list or proof of current availability.",
    checked: "2026-11-16",
  }],
  "Electronic Arts": [{
    locations: [{ city: "Vancouver", country: "Canada" }],
    source: "https://ca.indeed.com/viewjob?jk=3453fad0cd91b7a6",
    label: "Documented software internship",
    description: "Third-party reproduction of EA SPORTS Software Engineer Co-op 216225, Vancouver; not an exhaustive company location list or proof of current availability.",
    checked: "2026-11-16",
  }],
  Tenstorrent: [{
    locations: [{ city: "Toronto", country: "Canada" }],
    source: "https://job-boards.greenhouse.io/tenstorrentuniversity/jobs/5256579007",
    label: "Documented software internship",
    description: "AI Software Intern, Infrastructure and Data Centre Deployment, Toronto; not an exhaustive company location list.",
    checked: "2026-11-16",
  }],
  Pinterest: [{
    locations: [{ city: "Toronto", country: "Canada" }],
    source: "https://www.pinterestcareers.com/jobs/8138039/software-engineering-intern-2027-toronto/",
    label: "Documented software internship",
    description: "Software Engineering Intern 2027, Toronto; not an exhaustive company location list.",
    checked: "2026-11-16",
  }],
  NVIDIA: [{
    locations: [{ city: "Toronto", country: "Canada" }],
    source: "https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite?locationHierarchy1=2fcb99c455831013ea529c3b93ba3236",
    label: "Current software job location",
    description: "Toronto is listed on three software/compiler roles; engineering verification roles are not counted as SWE.",
    checked: "2026-11-16",
    audit: {
      source: "https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite?locationHierarchy1=2fcb99c455831013ea529c3b93ba3236",
      label: "Canada current jobs audit",
      description: "2026-11-16: reviewed all 17 Canada-filtered job cards on one page; three direct software/compiler postings list Toronto and Canada remote. No SWE internship was identified; an ASIC verification internship is hardware. Other boards, unlisted jobs and remote province restrictions are outside this snapshot.",
    },
  }, {
    locations: [{ city: "Canada (remote)", country: "Canada" }],
    source: "https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite/job/Senior-Software-Engineer---DGX-Cloud_JR2028921",
    label: "Remote SWE eligibility",
    description: "Canada remote is listed for specific software roles; province restrictions should be verified per posting.",
    checked: "2026-11-16",
  }],
};
