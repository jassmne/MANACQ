export const CHMSU_COLLEGES_DEPARTMENTS = [
  'College of Arts and Sciences (CAS)',
  'College of Business Management and Accountancy (CBMA)',
  'College of Computer Studies (CCS)',
  'College of Education (COED)',
  'College of Engineering (COE)',
  'College of Industrial Technology (CIT)',
];

export const CHMSU_PROGRAMS = [
  // College of Arts and Sciences (CAS)
  {
    code: 'BS Psychology',
    label: 'Bachelor of Science in Psychology',
    college: 'College of Arts and Sciences (CAS)',
  },
  {
    code: 'BA Social Science',
    label: 'Bachelor of Arts in Social Science',
    college: 'College of Arts and Sciences (CAS)',
  },

  // College of Business Management and Accountancy (CBMA)
  {
    code: 'BSHM',
    label: 'Bachelor of Science in Hospitality Management',
    college: 'College of Business Management and Accountancy (CBMA)',
  },

  // College of Computer Studies (CCS)
  {
    code: 'BSIS',
    label: 'Bachelor of Science in Information Systems (BSIS)',
    college: 'College of Computer Studies (CCS)',
  },

  // College of Education (COED)
  {
    code: 'BECEd',
    label: 'Bachelor of Early Childhood Education',
    college: 'College of Education (COED)',
  },
  {
    code: 'BPEd',
    label: 'Bachelor of Physical Education',
    college: 'College of Education (COED)',
  },
  {
    code: 'BSEd-English',
    label: 'Bachelor of Secondary Education — Major in English',
    college: 'College of Education (COED)',
  },
  {
    code: 'BSEd-Filipino',
    label: 'Bachelor of Secondary Education — Major in Filipino',
    college: 'College of Education (COED)',
  },
  {
    code: 'BSEd-Mathematics',
    label: 'Bachelor of Secondary Education — Major in Mathematics',
    college: 'College of Education (COED)',
  },
  {
    code: 'BSEd-Science',
    label: 'Bachelor of Secondary Education — Major in Science',
    college: 'College of Education (COED)',
  },
  {
    code: 'BSNEd',
    label: 'Bachelor of Special Needs Education',
    college: 'College of Education (COED)',
  },

  // College of Engineering (COE)
  {
    code: 'BSCE',
    label: 'Bachelor of Science in Civil Engineering (BSCE)',
    college: 'College of Engineering (COE)',
  },

  // College of Industrial Technology (CIT)
  {
    code: 'BIT-ADT',
    label: 'Bachelor of Industrial Technology — Major in Architectural Drafting Technology',
    college: 'College of Industrial Technology (CIT)',
  },
  {
    code: 'BIT-AT',
    label: 'Bachelor of Industrial Technology — Major in Automotive Technology',
    college: 'College of Industrial Technology (CIT)',
  },
];

export const CHMSU_PROGRAM_GROUPS = CHMSU_COLLEGES_DEPARTMENTS.map((college) => ({
  college,
  programs: CHMSU_PROGRAMS.filter((p) => p.college === college),
})).filter((group) => group.programs.length > 0);

export function getCollegeForProgram(programOrSection?: string | null): string {
  const value = String(programOrSection || '').trim().toUpperCase();
  if (!value) return '';

  // Exact match by configured program code prefix first
  for (const prog of CHMSU_PROGRAMS) {
    if (value.startsWith(prog.code.toUpperCase())) {
      return prog.college;
    }
  }

  if (value.startsWith('BSIS')) {
    return 'College of Computer Studies (CCS)';
  }
  if (value.startsWith('BSHM') || value.includes('HOSPITALITY')) {
    return 'College of Business Management and Accountancy (CBMA)';
  }
  if (value.startsWith('BSCE') || value.includes('CIVIL ENGINEERING')) {
    return 'College of Engineering (COE)';
  }
  if (value.startsWith('BIT') || value.includes('INDUSTRIAL TECHNOLOGY')) {
    return 'College of Industrial Technology (CIT)';
  }
  if (
    value.startsWith('BSED') ||
    value.startsWith('BECED') ||
    value.startsWith('BPED') ||
    value.startsWith('BSNED') ||
    value.startsWith('BEED')
  ) {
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
