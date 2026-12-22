// PROJ-EDIT-01 · pure helpers to edit a project's name and description.
// Only these two columns change: ID, file, recipe, components, variants, runs,
// consumption, costs and quotation snapshots are never touched.

export const PROJECT_NAME_MAX = 120;
export const PROJECT_DESCRIPTION_MAX = 1000;

export type ProjectDetails = { name: string; description: string | null };
export type ProjectDetailsInput = { name: string; description: string };

export type ProjectDetailsCheck =
  | { ok: true; value: ProjectDetails }
  | { ok: false; error: "nameRequired" | "nameTooLong" | "descriptionTooLong" };

/** Same rules as print_projects: name 1–120 characters after trimming; an empty description is stored as null. */
export function normalizeProjectDetails(input: ProjectDetailsInput): ProjectDetailsCheck {
  const name = input.name.trim();
  const description = input.description.trim();
  if (!name) return { ok: false, error: "nameRequired" };
  if ([...name].length > PROJECT_NAME_MAX) return { ok: false, error: "nameTooLong" };
  if ([...description].length > PROJECT_DESCRIPTION_MAX) return { ok: false, error: "descriptionTooLong" };
  return { ok: true, value: { name, description: description || null } };
}

export function sameProjectDetails(a: ProjectDetails, b: ProjectDetails): boolean {
  return a.name === b.name && (a.description ?? null) === (b.description ?? null);
}
