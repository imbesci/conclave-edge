import type { Space } from "@/lib/api";
import type { SlidePacksListResponse, LogoPosition, SlidePackScope } from "@/lib/files/slide-packs";
import type { Dispatch, SetStateAction } from "react";
import { slugify } from "./slide-packs-helpers";
import { useNewSlidePack } from "./useNewSlidePack";

type PackNameFieldProps = {
  name: string;
  setName: Dispatch<SetStateAction<string>>;
  setSlug: Dispatch<SetStateAction<string>>;
  slugEdited: boolean;
};
export function PackNameField({ name, setName, setSlug, slugEdited }: PackNameFieldProps) {
  return (
    <label className="flex flex-col gap-1 text-[12px] text-[var(--muted-text)]">
      <span>Pack name *</span>
      <input
        required
        className="inp"
        placeholder="e.g. Acme Corporate Master"
        value={name}
        onChange={(e) => {
          const v = e.target.value;
          setName(v);
          if (!slugEdited) setSlug(slugify(v));
        }}
      />
    </label>
  );
}
type PackDivisionFieldProps = {
  res: SlidePacksListResponse | null;
  divisionId: string;
  setDivisionId: Dispatch<SetStateAction<string>>;
};
export function PackDivisionField({ res, divisionId, setDivisionId }: PackDivisionFieldProps) {
  return (
    <label className="flex flex-col gap-1 text-[12px] text-[var(--muted-text)]">
      <span>Division *</span>
      <select className="inp" required value={divisionId} onChange={(e) => setDivisionId(e.target.value)}>
        <option value="">Select division…</option>
        {(res?.manageable_divisions ?? []).map((d) => (
          <option key={d.division_id} value={d.division_id}>
            {d.name}
          </option>
        ))}
      </select>
    </label>
  );
}
type PackGroupFieldProps = {
  res: SlidePacksListResponse | null;
  groupId: string;
  setGroupId: Dispatch<SetStateAction<string>>;
};
export function PackGroupField({ res, groupId, setGroupId }: PackGroupFieldProps) {
  return (
    <label className="flex flex-col gap-1 text-[12px] text-[var(--muted-text)]">
      <span>Group *</span>
      <select className="inp" required value={groupId} onChange={(e) => setGroupId(e.target.value)}>
        <option value="">Select group…</option>
        {(res?.manageable_groups ?? []).map((g) => (
          <option key={g.group_id} value={g.group_id}>
            {g.display_name}
          </option>
        ))}
      </select>
    </label>
  );
}
type PackSpaceFieldProps = { spaces: Space[]; spaceId: string; setSpaceId: Dispatch<SetStateAction<string>> };
export function PackSpaceField({ spaces, spaceId, setSpaceId }: PackSpaceFieldProps) {
  return (
    <label className="flex flex-col gap-1 text-[12px] text-[var(--muted-text)]">
      <span>Space *</span>
      <select className="inp" required value={spaceId} onChange={(e) => setSpaceId(e.target.value)}>
        <option value="">Select space…</option>
        {spaces.map((s) => (
          <option key={s.space_id} value={s.space_id}>
            {s.name} ({s.kind})
          </option>
        ))}
      </select>
    </label>
  );
}
type LogoPlacementFieldProps = {
  logoPosition: LogoPosition;
  setLogoPosition: Dispatch<SetStateAction<LogoPosition>>;
};
export function LogoPlacementField({ logoPosition, setLogoPosition }: LogoPlacementFieldProps) {
  return (
    <label className="flex flex-col gap-1 text-[12px] text-[var(--muted-text)]">
      <span>Logo placement</span>
      <select
        className="inp"
        value={logoPosition}
        onChange={(e) => setLogoPosition(e.target.value as LogoPosition)}
      >
        <option value="top_right">Top right</option>
        <option value="top_left">Top left</option>
        <option value="bottom_right">Bottom right</option>
        <option value="bottom_left">Bottom left</option>
        <option value="none">Do not overlay logo (template already has one)</option>
      </select>
    </label>
  );
}
type NewSlidePackFieldsProps = {
  spaces: Space[];
  groupId: string;
  setGroupId: Dispatch<SetStateAction<string>>;
  res: SlidePacksListResponse | null;
  scope: SlidePackScope;
  setScope: Dispatch<SetStateAction<SlidePackScope>>;
  divisionId: string;
  setDivisionId: Dispatch<SetStateAction<string>>;
  name: string;
  setName: Dispatch<SetStateAction<string>>;
  slug: string;
  setSlug: Dispatch<SetStateAction<string>>;
  slugEdited: boolean;
  setSlugEdited: Dispatch<SetStateAction<boolean>>;
  spaceId: string;
  setSpaceId: Dispatch<SetStateAction<string>>;
  whenToUse: string;
  setWhenToUse: Dispatch<SetStateAction<string>>;
  newSlidePack: ReturnType<typeof useNewSlidePack>;
};
type SlugFieldProps = {
  slug: string;
  setSlug: Dispatch<SetStateAction<string>>;
  setSlugEdited: Dispatch<SetStateAction<boolean>>;
};

function SlugField({ slug, setSlug, setSlugEdited }: SlugFieldProps) {
  return (
    <label className="flex flex-col gap-1 text-[12px] text-[var(--muted-text)]">
      <span>Slug (used by agents) *</span>
      <input
        required
        className="inp font-mono"
        placeholder="e.g. acme-master"
        value={slug}
        onChange={(e) => {
          setSlugEdited(true);
          setSlug(e.target.value.toLowerCase());
        }}
      />
    </label>
  );
}

type ScopeFieldProps = {
  spaces: Space[];
  res: SlidePacksListResponse | null;
  scope: SlidePackScope;
  setScope: Dispatch<SetStateAction<SlidePackScope>>;
};

function ScopeField({ spaces, res, scope, setScope }: ScopeFieldProps) {
  return (
    <label className="flex flex-col gap-1 text-[12px] text-[var(--muted-text)]">
      <span>Scope *</span>
      <select className="inp" value={scope} onChange={(e) => setScope(e.target.value as SlidePackScope)}>
        {res?.can_manage_global && <option value="global">Firm-wide (Global)</option>}
        {(res?.manageable_divisions.length ?? 0) > 0 && <option value="division">Division</option>}
        {(res?.manageable_groups.length ?? 0) > 0 && <option value="group">Group</option>}
        {spaces.length > 0 && <option value="space">Specific Space</option>}
      </select>
    </label>
  );
}

type WhenToUseFieldProps = { whenToUse: string; setWhenToUse: Dispatch<SetStateAction<string>> };

function WhenToUseField({ whenToUse, setWhenToUse }: WhenToUseFieldProps) {
  return (
    <label className="flex flex-col gap-1 text-[12px] text-[var(--muted-text)] sm:col-span-2">
      <span>When agents should pick this pack</span>
      <input
        className="inp"
        placeholder="e.g. Default for external client pitches and quarterly board updates"
        value={whenToUse}
        onChange={(e) => setWhenToUse(e.target.value)}
      />
    </label>
  );
}

type BrandNameFieldProps = { brandName: string; setBrandName: Dispatch<SetStateAction<string>> };

function BrandNameField({ brandName, setBrandName }: BrandNameFieldProps) {
  return (
    <label className="flex flex-col gap-1 text-[12px] text-[var(--muted-text)]">
      <span>Brand name (optional)</span>
      <input
        className="inp"
        placeholder="e.g. Acme Capital"
        value={brandName}
        onChange={(e) => setBrandName(e.target.value)}
      />
    </label>
  );
}

type FooterFieldProps = { footerText: string; setFooterText: Dispatch<SetStateAction<string>> };

function FooterField({ footerText, setFooterText }: FooterFieldProps) {
  return (
    <label className="flex flex-col gap-1 text-[12px] text-[var(--muted-text)]">
      <span>Default slide footer (optional)</span>
      <input
        className="inp"
        placeholder="e.g. ACME CAPITAL — CONFIDENTIAL"
        value={footerText}
        onChange={(e) => setFooterText(e.target.value)}
      />
    </label>
  );
}

type TemplateFieldProps = { setTemplateFile: Dispatch<SetStateAction<File | null>> };

function TemplateField({ setTemplateFile }: TemplateFieldProps) {
  return (
    <label className="flex flex-col gap-1 text-[12px] text-[var(--muted-text)] sm:col-span-2">
      <span>PowerPoint template (.pptx or .potx) *</span>
      <input
        type="file"
        required
        accept=".pptx,.potx"
        onChange={(e) => setTemplateFile(e.target.files?.[0] ?? null)}
      />
    </label>
  );
}

type FontsFieldProps = { setFontFiles: Dispatch<SetStateAction<File[]>> };

function FontsField({ setFontFiles }: FontsFieldProps) {
  return (
    <label className="flex flex-col gap-1 text-[12px] text-[var(--muted-text)]">
      <span>Custom chart fonts (.ttf / .otf, up to 4, optional)</span>
      <input
        type="file"
        multiple
        accept=".ttf,.otf"
        onChange={(e) => setFontFiles(Array.from(e.target.files ?? []).slice(0, 4))}
      />
    </label>
  );
}

export function NewSlidePackFields({
  spaces,
  groupId,
  setGroupId,
  res,
  scope,
  setScope,
  divisionId,
  setDivisionId,
  name,
  setName,
  slug,
  setSlug,
  slugEdited,
  setSlugEdited,
  spaceId,
  setSpaceId,
  whenToUse,
  setWhenToUse,
  newSlidePack,
}: NewSlidePackFieldsProps) {
  const {
    brandName,
    setBrandName,
    footerText,
    setFooterText,
    logoPosition,
    setLogoPosition,
    setTemplateFile,
    setLogoLightFile,
    setLogoDarkFile,
    setFontFiles,
  } = newSlidePack;

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <PackNameField name={name} setName={setName} setSlug={setSlug} slugEdited={slugEdited} />
      <SlugField slug={slug} setSlug={setSlug} setSlugEdited={setSlugEdited} />

      <ScopeField spaces={spaces} res={res} scope={scope} setScope={setScope} />

      {scope === "division" && (
        <PackDivisionField res={res} divisionId={divisionId} setDivisionId={setDivisionId} />
      )}

      {scope === "group" && <PackGroupField res={res} groupId={groupId} setGroupId={setGroupId} />}

      {scope === "space" && <PackSpaceField spaces={spaces} spaceId={spaceId} setSpaceId={setSpaceId} />}

      <WhenToUseField whenToUse={whenToUse} setWhenToUse={setWhenToUse} />

      <BrandNameField brandName={brandName} setBrandName={setBrandName} />
      <FooterField footerText={footerText} setFooterText={setFooterText} />

      <TemplateField setTemplateFile={setTemplateFile} />

      <label className="flex flex-col gap-1 text-[12px] text-[var(--muted-text)]">
        <span>Light-background logo (.png / .jpg, optional)</span>
        <input
          type="file"
          accept=".png,.jpg,.jpeg"
          onChange={(e) => setLogoLightFile(e.target.files?.[0] ?? null)}
        />
      </label>
      <label className="flex flex-col gap-1 text-[12px] text-[var(--muted-text)]">
        <span>Dark-background logo (.png / .jpg, optional)</span>
        <input
          type="file"
          accept=".png,.jpg,.jpeg"
          onChange={(e) => setLogoDarkFile(e.target.files?.[0] ?? null)}
        />
      </label>

      <LogoPlacementField logoPosition={logoPosition} setLogoPosition={setLogoPosition} />
      <FontsField setFontFiles={setFontFiles} />
    </div>
  );
}
