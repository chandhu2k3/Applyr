// Canonical profile fields the extension can understand. One catalog for both
// the semantic classifier and the "learn this answer" fallback. A field only
// maps deterministically here; anything else falls through to the approved
// answer bank and then to the user ("needs you").
//
// Rules of the road:
// - sensitive fields (demographics, gov ids, DOB) are never auto-filled from
//   anything except an explicitly approved answer-bank entry.
// - "other person" fields (references, emergency contacts, managers) never
//   receive the candidate's own data.

export type FieldCategory =
  | "identity" | "contact" | "location" | "link" | "work"
  | "education" | "preference" | "document" | "sensitive";

export type CatalogField = {
  key: string;
  label: string;
  category: FieldCategory;
  /** Human-friendly phrases used for fuzzy matching. */
  aliases: string[];
  /** Strong label patterns; a hit is near-certain. */
  patterns: RegExp[];
  /** HTML autocomplete tokens that imply this field. */
  autocomplete?: string[];
  /** Flagged sensitive: bank-only, never guessed. */
  sensitive?: boolean;
};

export const CATALOG: CatalogField[] = [
  {
    key: "firstName", label: "First name", category: "identity",
    aliases: ["first name", "given name", "given names", "forename", "fname", "first"],
    patterns: [/\bfirst\s*name\b/i, /\bgiven\s*names?\b/i, /\bforename\b/i],
    autocomplete: ["given-name"],
  },
  {
    key: "lastName", label: "Last name", category: "identity",
    aliases: ["last name", "surname", "family name", "lname", "last"],
    patterns: [/\blast\s*name\b/i, /\bsur\s*name\b/i, /\bfamily\s*name\b/i],
    autocomplete: ["family-name"],
  },
  {
    key: "fullName", label: "Full name", category: "identity",
    aliases: ["full name", "your name", "name", "legal name", "applicant name"],
    patterns: [/\bfull\s*name\b/i, /\byour\s*name\b/i, /\blegal\s*name\b/i, /^\s*name\s*$/i],
    autocomplete: ["name"],
  },
  {
    key: "email", label: "Email", category: "contact",
    aliases: ["email", "email address", "e-mail", "email id", "mail id", "contact email"],
    patterns: [/\be[-\s]?mail\b/i],
    autocomplete: ["email"],
  },
  {
    key: "phone", label: "Phone", category: "contact",
    aliases: ["phone", "phone number", "mobile", "mobile number", "contact number", "cell", "whatsapp"],
    patterns: [/\bphone\b/i, /\bmobile\b/i, /\bcontact\s*(no|number)\b/i, /\bcell\b/i],
    autocomplete: ["tel", "tel-national"],
  },
  {
    key: "address", label: "Street address", category: "location",
    aliases: ["address", "street address", "address line", "mailing address", "residential address"],
    patterns: [/\b(street|mailing|residential|home)\s*address\b/i, /^\s*address(\s*line\s*\d*)?\s*$/i],
    autocomplete: ["street-address", "address-line1"],
  },
  {
    key: "city", label: "City", category: "location",
    aliases: ["city", "town", "current city", "city of residence"],
    patterns: [/\bcity\b/i, /\btown\b/i],
    autocomplete: ["address-level2"],
  },
  {
    key: "state", label: "State", category: "location",
    aliases: ["state", "province", "region"],
    patterns: [/\bstate\b/i, /\bprovince\b/i],
    autocomplete: ["address-level1"],
  },
  {
    key: "country", label: "Country", category: "location",
    aliases: ["country", "country of residence", "current country"],
    patterns: [/\bcountry\b/i],
    autocomplete: ["country", "country-name"],
  },
  {
    key: "zip", label: "Postal code", category: "location",
    aliases: ["zip", "zip code", "postal code", "postcode", "pin code", "pincode"],
    patterns: [/\b(zip|postal|pin)\s*code\b/i, /\bpincode\b/i, /\bzip\b/i],
    autocomplete: ["postal-code"],
  },
  {
    key: "linkedin", label: "LinkedIn", category: "link",
    aliases: ["linkedin", "linkedin profile", "linkedin url"],
    patterns: [/\blinked\s*in\b/i],
  },
  {
    key: "github", label: "GitHub", category: "link",
    aliases: ["github", "github profile", "github url"],
    patterns: [/\bgit\s*hub\b/i],
  },
  {
    key: "portfolio", label: "Portfolio / website", category: "link",
    aliases: ["portfolio", "personal website", "website", "website url", "personal site", "blog"],
    patterns: [/\bportfolio\b/i, /\bpersonal\s*(web)?site\b/i, /^\s*website(\s*url)?\s*$/i],
    autocomplete: ["url"],
  },
  {
    key: "company", label: "Current company", category: "work",
    aliases: ["current company", "employer", "organization", "company", "current employer", "organisation"],
    patterns: [/\b(current\s+)?(company|employer|organisation|organization)\b/i],
    autocomplete: ["organization"],
  },
  {
    key: "jobTitle", label: "Current role", category: "work",
    aliases: ["job title", "current role", "current title", "designation", "position", "current position"],
    patterns: [/\b(job\s*title|current\s*(role|title|position)|designation)\b/i],
    autocomplete: ["organization-title"],
  },
  {
    key: "experienceYears", label: "Years of experience", category: "work",
    aliases: ["years of experience", "total experience", "work experience", "experience in years", "experience"],
    patterns: [/\b(years?|yrs?)\s+of\s+experience\b/i, /\bwork\s+experience\b/i, /^\s*experience\s*$/i],
  },
  {
    key: "skills", label: "Skills", category: "work",
    aliases: ["skills", "key skills", "technical skills", "competencies", "skill set"],
    patterns: [/\bskills?\b/i],
  },
  {
    key: "education", label: "University / institution", category: "education",
    aliases: ["university", "college", "institution", "school", "institute", "alma mater", "college name", "university name"],
    patterns: [/\b(university|college|institution|institute|school|alma mater)\b/i],
  },
  {
    key: "degree", label: "Degree", category: "education",
    aliases: ["degree", "qualification", "highest degree", "highest qualification", "education level", "course"],
    patterns: [/\bdegree\b/i, /\bqualification\b/i],
  },
  {
    key: "fieldOfStudy", label: "Field of study", category: "education",
    aliases: ["field of study", "major", "stream", "discipline", "specialization", "branch"],
    patterns: [/\b(field\s+of\s+study|major|stream|discipline|speciali[sz]ation|branch)\b/i],
  },
  {
    key: "graduationDate", label: "Graduation date / year", category: "education",
    aliases: ["graduation date", "graduation year", "year of graduation", "year of passing", "passing year", "expected graduation"],
    patterns: [/\b(graduation|passing|grad)\s*(date|year)\b/i, /\byear\s+of\s+(passing|graduation)\b/i],
  },
  {
    key: "gpa", label: "CGPA / GPA", category: "education",
    aliases: ["cgpa", "gpa", "percentage", "grade", "grade point average"],
    patterns: [/\b(c?gpa|grade\s*point|percentage|marks?)\b/i],
  },
  {
    key: "workAuthorization", label: "Work authorization", category: "work",
    aliases: ["work authorization", "authorized to work", "authorised to work", "legally authorized to work", "right to work", "work eligibility", "eligible to work"],
    patterns: [/\b(work\s*authori[sz]ation|authori[sz]ed\s+to\s+work|right\s+to\s+work|eligible\s+to\s+work|legally\s+(allowed|eligible)\s+to\s+work)\b/i],
  },
  {
    key: "sponsorship", label: "Visa sponsorship", category: "work",
    aliases: ["sponsorship", "require sponsorship", "need sponsorship", "visa sponsorship", "sponsorship requirement"],
    patterns: [/\bsponsor(ship)?\b/i],
  },
  {
    key: "noticePeriod", label: "Notice period", category: "preference",
    aliases: ["notice period", "availability to start", "joining time", "how soon can you join", "available from"],
    patterns: [/\bnotice\s*period\b/i, /\b(joining\s*time|available\s+from|start\s+date)\b/i],
  },
  {
    key: "salary", label: "Expected salary / CTC", category: "preference",
    aliases: ["expected salary", "expected ctc", "salary expectation", "desired salary", "compensation expectation", "expected compensation", "expected pay"],
    patterns: [/\b(expected|desired|required)\s*(salary|ctc|compensation|pay)\b/i, /\b(salary|compensation|ctc)\s*(expectation|expected)\b/i, /^\s*expected\s*ctc\b/i],
  },
  {
    key: "relocation", label: "Willing to relocate", category: "preference",
    aliases: ["willing to relocate", "relocation", "open to relocate", "willing to move"],
    patterns: [/\brelocat(e|ion)\b/i],
  },
  {
    key: "resume", label: "Resume / CV attachment", category: "document",
    aliases: ["resume", "cv", "upload resume", "upload cv", "curriculum vitae", "resume upload"],
    patterns: [/\b(resume|curriculum\s*vitae|cv)\b/i],
  },
  {
    key: "coverLetter", label: "Cover letter", category: "document",
    aliases: ["cover letter", "motivation letter", "cover note"],
    patterns: [/\bcover\s*(letter|note)\b/i],
  },

  // Sensitive — bank-only, never guessed, never from profile inference.
  {
    key: "gender", label: "Gender", category: "sensitive", sensitive: true,
    aliases: ["gender", "sex"],
    patterns: [/\bgender\b/i],
  },
  {
    key: "dob", label: "Date of birth", category: "sensitive", sensitive: true,
    aliases: ["date of birth", "dob", "birth date", "birthday"],
    patterns: [/\b(date\s+of\s+birth|birth\s*date|dob|birthday)\b/i],
    autocomplete: ["bday"],
  },
  {
    key: "veteran", label: "Veteran status", category: "sensitive", sensitive: true,
    aliases: ["veteran status", "veteran", "protected veteran"],
    patterns: [/\bveteran\b/i],
  },
  {
    key: "disability", label: "Disability status", category: "sensitive", sensitive: true,
    aliases: ["disability", "disability status", "disabled"],
    patterns: [/\bdisabilit(y|ies)\b/i],
  },
  {
    key: "ethnicity", label: "Race / ethnicity", category: "sensitive", sensitive: true,
    aliases: ["race", "ethnicity", "ethnic origin", "racial identity"],
    patterns: [/\b(race|ethnicity|ethnic\s+origin)\b/i],
  },
  {
    key: "nationality", label: "Nationality", category: "sensitive", sensitive: true,
    aliases: ["nationality", "citizenship"],
    patterns: [/\b(nationality|citizenship)\b/i],
  },
  {
    key: "ssn", label: "National ID / SSN", category: "sensitive", sensitive: true,
    aliases: ["ssn", "social security number", "national id", "aadhaar", "aadhar", "pan number", "passport number"],
    patterns: [/\b(ssn|social\s+security|aadha?ar|pan\s*(number|no)|passport\s*(number|no))\b/i],
  },
];

// Fields that ask about SOMEONE ELSE — never fill the candidate's own data.
export const OTHER_PERSON_PATTERNS: RegExp[] = [
  /\b(reference|referee|references)\b/i,
  /\bemergency\s+contact\b/i,
  /\b(next\s+of\s+kin|guardian|parent|parents|spouse|father|mother)\b/i,
  /\b(reporting\s+manager|supervisor|manager'?s?\s+(name|email|phone)|recruiter'?s?\s+name|company\s+email|employer\s+email)\b/i,
];

// Field context where the label refers to the JOB / target company, not the
// candidate's own current employer or current pay.
export const EXCLUDE_CONTEXT: Record<string, RegExp[]> = {
  company: [/\b(company|employer)\s+(you|are|applying|want|wish|target)/i, /\bapplying\s+to\b/i, /\b(target|desired|preferred)\s+(company|employer)\b/i, /\bcompany\s+website\b/i],
  salary: [/\bcurrent\s+(salary|ctc|compensation)\b/i],
  experienceYears: [/\b(role|job|position)\s+(requires|needed|minimum|required)\b/i],
  portfolio: [/\bcompany\s+website\b/i],
};

export const SENSITIVE_KEYS = new Set(CATALOG.filter((f) => f.sensitive).map((f) => f.key));

export function catalogByKey(key: string): CatalogField | undefined {
  return CATALOG.find((f) => f.key === key);
}
