export type Role = "admin" | "client";
export type ReviewStatus =
  "review" | "submitted" | "cancelled" | "acknowledged";
export interface Auth {
  role: Role;
  project_id: number | null;
  name: string;
  csrf: string;
}
export interface ProjectBase {
  id: number;
  name: string;
  client: string;
  email?: string;
  description: string;
  created_at: string;
  archived: number;
}
export interface ProjectSummary extends ProjectBase {
  phases: number;
  documents: number;
  comments: number;
}
export interface ReviewAlert {
  decision_id: number;
  document_id: number;
  project_id: number;
  project_name: string;
  document_name: string;
  revision: number;
  client_name: string;
  submitted_at: string;
}
export interface DocumentSummary {
  id: number;
  root_id: number;
  revision: number;
  superseded: number;
  name: string;
  pages: number;
  size: number;
  created_at: string;
  locked: number;
  archived: number;
  comments: number;
  status: ReviewStatus;
}
export interface Phase {
  id: number;
  name: string;
  position: number;
  archived: number;
  documents: DocumentSummary[];
}
export interface Project extends ProjectBase {
  phases: Phase[];
  access_enabled?: number;
  access_expires_at?: number;
}
export interface Pin {
  page: number;
  x: number;
  y: number;
}
export interface Comment extends Pin {
  mine: number;
  edited_at?: string;
  id: number;
  number: number;
  document_id: number;
  body: string;
  author: string;
  role: Role;
  created_at: string;
}
export interface Decision {
  id: number;
  status: ReviewStatus;
  author: string;
  role: Role;
  created_at: string;
  note: string;
}
export interface Doc extends Omit<DocumentSummary, "comments" | "status"> {
  version: string;
  phase_id: number;
  project_id: number;
  phase_name: string;
  project_name: string;
  comments: Comment[];
  decisions: Decision[];
  revisions?: DocumentSummary[];
}
export interface Notification {
  id: number;
  kind: "document" | "studio_response";
  project_name: string;
  document_name: string;
  email: string;
  status: "sent" | "pending" | "failed";
  last_error: string;
  created_at: string;
  attempts: number;
}
export interface Audit {
  id: number;
  action: string;
  detail: string;
  author: string;
  created_at: string;
}
export interface UpdateStatus {
  status?: string;
  repo?: string;
  branch?: string;
  current_version?: string;
  remote_version?: string;
  release_notes?: string;
  checked_at?: string;
  message?: string;
}
export interface Settings {
  version: string;
  portal_name: string;
  public_url: string;
  smtp_configured: boolean;
  updates_enabled: boolean;
  update_pending: boolean;
  check_pending: boolean;
  update_status: UpdateStatus;
}
export interface Created {
  id: number;
  name?: string;
  pages?: number;
}
export interface Viewport {
  width: number;
  height: number;
}
export interface RenderTask {
  cancel(): void;
  promise: Promise<void>;
}
export interface PdfPage {
  getViewport(options: { scale: number }): Viewport;
  render(options: {
    canvasContext: CanvasRenderingContext2D;
    viewport: Viewport;
    transform?: number[];
  }): RenderTask;
}
export interface Pdf {
  getPage(page: number): Promise<PdfPage>;
  destroy(): Promise<void>;
}
export interface PdfJs {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument(options: Record<string, unknown>): { promise: Promise<Pdf> };
}
export interface State {
  auth: Auth | null;
  projects: ProjectSummary[];
  project: Project | null;
  doc: Doc | null;
  pdf: Pdf | null;
  page: number;
  zoom: number;
  filter: string;
  selected: number | null;
  draft: (Pin & { editId?: number }) | null;
  view: string;
  renderToken: number;
  renderTask: RenderTask | null;
}
