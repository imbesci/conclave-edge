import { downloadBlob } from "../http/downloads";
import { enc, parseApiError, qs, req, reqForm } from "../http/request";
import { authHeaders } from "../http/session";

export type SlidePackScope = "global" | "division" | "group" | "space";
export type LogoPosition = "top_right" | "top_left" | "bottom_right" | "bottom_left" | "none";

export type SlidePackIcon = {
  id: string;
  label: string;
  alt_text?: string;
  category?: string;
  kind: "vector_shape" | "vector_group" | "svg_picture" | "raster_picture" | string;
  slide_index: number;
  shape_id: string;
  aspect_ratio?: number;
  tags?: string[];
};

export type SlidePackLayout = {
  index: number;
  name: string;
  role: string;
  type?: string;
  placeholders?: string[];
};

export type SlidePackSampleSlide = {
  slide_index: number;
  layout_name: string;
  layout_role: string;
  title: string;
  is_icon_sheet?: boolean;
  icon_count?: number;
};

export type SlidePackCatalog = {
  slide_size?: { width_emu?: number; height_emu?: number; aspect?: string };
  is_template?: boolean;
  styling_mode?: string;
  theme?: {
    name?: string;
    heading_font?: string;
    body_font?: string;
    colors?: Record<string, string>;
  };
  layout_count?: number;
  layouts?: SlidePackLayout[];
  sample_slide_count?: number;
  sample_slides?: SlidePackSampleSlide[];
  icon_count?: number;
  icon_categories?: string[];
  icons?: SlidePackIcon[];
};

export type SlidePack = {
  pack_id: string;
  slug: string;
  scope: SlidePackScope;
  scope_label: string;
  division_id?: string | null;
  group_id?: string | null;
  space_id?: string | null;
  name: string;
  description: string;
  when_to_use: string;
  tags: string[];
  is_default: boolean;
  is_effective_default?: boolean;
  epoch_restricted?: boolean;
  enabled: boolean;
  template_filename: string;
  template_sha256: string;
  template_size_bytes: number;
  has_logo_light: boolean;
  has_logo_dark: boolean;
  logo_light_filename?: string | null;
  logo_dark_filename?: string | null;
  logo_position: LogoPosition;
  logo_width_in?: number | null;
  brand_name: string;
  footer_text: string;
  font_filenames: string[];
  font_count: number;
  version: number;
  layout_count: number;
  sample_slide_count: number;
  icon_count: number;
  icon_categories: string[];
  sample_icon_labels: string[];
  theme_summary: {
    heading_font?: string;
    body_font?: string;
    colors?: Record<string, string>;
  };
  can_edit?: boolean;
  created_by: string;
  updated_by: string;
  created_at: string;
  updated_at: string;
};

export type SlidePackDetail = SlidePack & { catalog: SlidePackCatalog };

export type SlidePacksListResponse = {
  slide_packs: SlidePack[];
  can_manage_global: boolean;
  manageable_divisions: { division_id: string; name: string }[];
  manageable_groups: { group_id: string; display_name: string }[];
};

export const slidePacksApi = {
  list: (opts?: { scope?: string; spaceId?: string; q?: string }) =>
    req<SlidePacksListResponse>(
      "GET",
      `/api/slide-packs${qs({ scope: opts?.scope, space_id: opts?.spaceId, q: opts?.q })}`,
    ),
  get: (packId: string) => req<SlidePackDetail>("GET", `/api/slide-packs/${enc(packId)}`),
  create: (form: FormData) => reqForm<SlidePackDetail>("/api/slide-packs", form, undefined, "POST"),
  patchJson: (packId: string, body: Record<string, unknown>) =>
    req<SlidePackDetail>("PATCH", `/api/slide-packs/${enc(packId)}`, body),
  patchForm: (packId: string, form: FormData) =>
    reqForm<SlidePackDetail>(`/api/slide-packs/${enc(packId)}`, form, undefined, "PATCH"),
  archive: (packId: string) =>
    req<{ archived: boolean; pack_id: string }>("DELETE", `/api/slide-packs/${enc(packId)}`),
  async download(packId: string, filename: string): Promise<void> {
    const r = await fetch(`/api/slide-packs/${enc(packId)}/download`, { headers: authHeaders() });
    if (!r.ok) throw await parseApiError(r);
    downloadBlob(await r.blob(), filename);
  },
};
