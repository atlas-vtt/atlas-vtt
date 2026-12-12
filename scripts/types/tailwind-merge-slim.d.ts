// Minimal declaration for the single twMerge import in src/utils/cn.ts (avoids loading
// tailwind-merge's 2,900-line declaration into root tsconfig; tsconfig.shared.json still checks the real package).
export type ClassNameValue = string | number | null | boolean | undefined | ClassNameValue[];
export function twMerge(...classLists: ClassNameValue[]): string;
