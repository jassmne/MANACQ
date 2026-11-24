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
  { code: 'BSIT', label: 'BS Information Technology (BSIT)' },
  { code: 'BSIS', label: 'BS Information Systems (BSIS)' },
  { code: 'BSCS', label: 'BS Computer Science (BSCS)' },
  { code: 'BS Chemistry', label: 'BS Chemistry' },
  { code: 'BS Biology', label: 'BS Biology' },
  { code: 'BS Applied Physics', label: 'BS Applied Physics' },
  { code: 'BSCE', label: 'BS Civil Engineering (BSCE)' },
  { code: 'BSEE', label: 'BS Electrical Engineering (BSEE)' },
  { code: 'BSECE', label: 'BS Electronics Engineering (BSECE)' },
  { code: 'BSME', label: 'BS Mechanical Engineering (BSME)' },
  { code: 'BSIndTech', label: 'BS Industrial Technology (BSIndTech)' },
  { code: 'BS Food Tech', label: 'BS Food Technology' },
  { code: 'BSEd-Science', label: 'Bachelor of Secondary Education — Science' },
];

export const YEAR_LEVELS = ['1', '2', '3', '4'];
export const SECTIONS = ['A', 'B', 'C', 'D', 'E'];

export const CHMSU_SECTION_GROUPS = CHMSU_PROGRAMS.map((prog) => ({
  label: prog.label,
  options: YEAR_LEVELS.flatMap((yr) => SECTIONS.map((sec) => `${prog.code} ${yr}-${sec}`)),
}));
