export const CHMSU_COLLEGES_DEPARTMENTS = [
  'College of Arts and Sciences (CAS)',
  'College of Computer Studies (CCS)',
  'College of Engineering (COE)',
  'College of Industrial Technology (CIT)',
  'College of Education (COED)',
  'Department of Chemistry & Physics',
  'Department of Electronics & Electrical Engineering',
];

export const CHMSU_PROGRAMS = [
  { code: 'BSIT', label: 'BS Information Technology (BSIT)', college: 'College of Computer Studies (CCS)' },
  { code: 'BSIS', label: 'BS Information Systems (BSIS)', college: 'College of Computer Studies (CCS)' },
  { code: 'BSCS', label: 'BS Computer Science (BSCS)', college: 'College of Computer Studies (CCS)' },
  { code: 'BS Chemistry', label: 'BS Chemistry', college: 'College of Arts and Sciences (CAS)' },
  { code: 'BS Biology', label: 'BS Biology', college: 'College of Arts and Sciences (CAS)' },
  { code: 'BS Applied Physics', label: 'BS Applied Physics', college: 'College of Arts and Sciences (CAS)' },
  { code: 'BSCE', label: 'BS Civil Engineering (BSCE)', college: 'College of Engineering (COE)' },
  { code: 'BSEE', label: 'BS Electrical Engineering (BSEE)', college: 'College of Engineering (COE)' },
  { code: 'BSECE', label: 'BS Electronics Engineering (BSECE)', college: 'College of Engineering (COE)' },
  { code: 'BSME', label: 'BS Mechanical Engineering (BSME)', college: 'College of Engineering (COE)' },
  { code: 'BSIndTech', label: 'BS Industrial Technology (BSIndTech)', college: 'College of Industrial Technology (CIT)' },
  { code: 'BS Food Tech', label: 'BS Food Technology', college: 'College of Industrial Technology (CIT)' },
  { code: 'BSEd-Science', label: 'Bachelor of Secondary Education — Science', college: 'College of Education (COED)' },
];

export function getCollegeForProgram(programOrSection?: string | null): string {
  const value = String(programOrSection || '').trim().toUpperCase();
  if (!value) return '';
  if (value.startsWith('BSIT') || value.startsWith('BSIS') || value.startsWith('BSCS')) {
    return 'College of Computer Studies (CCS)';
  }
  if (value.startsWith('BSCE') || value.startsWith('BSEE') || value.startsWith('BSECE') || value.startsWith('BSME')) {
    return 'College of Engineering (COE)';
  }
  if (value.startsWith('BSINDTECH') || value.startsWith('BS FOOD TECH') || value.startsWith('BSFT')) {
    return 'College of Industrial Technology (CIT)';
  }
  if (value.startsWith('BSED') || value.startsWith('BEED') || value.startsWith('BTLED')) {
    return 'College of Education (COED)';
  }
  return 'College of Arts and Sciences (CAS)';
}

export const YEAR_LEVELS = ['1', '2', '3', '4'];
export const SECTIONS = ['A', 'B', 'C', 'D', 'E'];

export const CHMSU_SECTION_GROUPS = CHMSU_PROGRAMS.map((prog) => ({
  label: prog.label,
  options: YEAR_LEVELS.flatMap((yr) => SECTIONS.map((sec) => `${prog.code} ${yr}-${sec}`)),
}));
