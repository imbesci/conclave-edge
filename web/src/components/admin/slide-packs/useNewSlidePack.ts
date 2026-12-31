import {
  type SlidePackScope,
  type SlidePackDetail,
  type LogoPosition,
  slidePacksApi,
} from "@/lib/files/slide-packs";
import { type Dispatch, type SetStateAction, type FormEvent, useState } from "react";
import { slugify } from "./slide-packs-helpers";

type UseNewSlidePackOptions = {
  groupId: string;
  setError: Dispatch<SetStateAction<string | null>>;
  scope: SlidePackScope;
  divisionId: string;
  load: () => Promise<void>;
  setExpandedId: Dispatch<SetStateAction<string | null>>;
  setDetails: Dispatch<SetStateAction<Record<string, SlidePackDetail>>>;
  setNotice: Dispatch<SetStateAction<string | null>>;
  setSubmitting: Dispatch<SetStateAction<boolean>>;
  setShowCreate: Dispatch<SetStateAction<boolean>>;
  name: string;
  setName: Dispatch<SetStateAction<string>>;
  slug: string;
  setSlug: Dispatch<SetStateAction<string>>;
  setSlugEdited: Dispatch<SetStateAction<boolean>>;
  spaceId: string;
  whenToUse: string;
  setWhenToUse: Dispatch<SetStateAction<string>>;
};

type UsePackUploadOptions = {
  options: UseNewSlidePackOptions;
  description: string;
  setDescription: Dispatch<SetStateAction<string>>;
  brandName: string;
  setBrandName: Dispatch<SetStateAction<string>>;
  footerText: string;
  setFooterText: Dispatch<SetStateAction<string>>;
  logoPosition: LogoPosition;
  isDefault: boolean;
  setIsDefault: Dispatch<SetStateAction<boolean>>;
};

function usePackUpload({
  options,
  description,
  setDescription,
  brandName,
  setBrandName,
  footerText,
  setFooterText,
  logoPosition,
  isDefault,
  setIsDefault,
}: UsePackUploadOptions) {
  const {
    groupId,
    setError,
    scope,
    divisionId,
    load,
    setExpandedId,
    setDetails,
    setNotice,
    setSubmitting,
    setShowCreate,
    name,
    setName,
    slug,
    setSlug,
    setSlugEdited,
    spaceId,
    whenToUse,
    setWhenToUse,
  } = options;
  const [templateFile, setTemplateFile] = useState<File | null>(null);
  const [logoLightFile, setLogoLightFile] = useState<File | null>(null);
  const [logoDarkFile, setLogoDarkFile] = useState<File | null>(null);
  const [fontFiles, setFontFiles] = useState<File[]>([]);
  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!templateFile) {
      setError("Choose a .pptx or .potx template file.");
      return;
    }
    const cleanSlug = slug.trim() || slugify(name);
    if (!cleanSlug) {
      setError("Enter a name and slug for the slide pack.");
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const fd = new FormData();
      fd.append("template", templateFile, templateFile.name);
      if (logoLightFile) fd.append("logo_light", logoLightFile, logoLightFile.name);
      if (logoDarkFile) fd.append("logo_dark", logoDarkFile, logoDarkFile.name);
      for (const ff of fontFiles.slice(0, 4)) fd.append("fonts", ff, ff.name);
      fd.append("name", name.trim());
      fd.append("slug", cleanSlug);
      fd.append("scope", scope);
      if (scope === "division" && divisionId) fd.append("division_id", divisionId);
      if (scope === "group" && groupId) fd.append("group_id", groupId);
      if (scope === "space" && spaceId) fd.append("space_id", spaceId);
      fd.append("when_to_use", whenToUse.trim());
      fd.append("description", description.trim());
      fd.append("brand_name", brandName.trim());
      fd.append("footer_text", footerText.trim());
      fd.append("logo_position", logoPosition);
      fd.append("is_default", String(isDefault));
      fd.append("enabled", "true");

      const created = await slidePacksApi.create(fd);
      setDetails((cur) => ({ ...cur, [created.pack_id]: created }));
      setExpandedId(created.pack_id);
      setShowCreate(false);
      setName("");
      setSlug("");
      setSlugEdited(false);
      setWhenToUse("");
      setDescription("");
      setBrandName("");
      setFooterText("");
      setIsDefault(false);
      setTemplateFile(null);
      setLogoLightFile(null);
      setLogoDarkFile(null);
      setFontFiles([]);
      setNotice(
        `Uploaded "${created.name}" (${created.layout_count} layouts, ${created.icon_count} corporate icons indexed).`,
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload slide pack.");
    } finally {
      setSubmitting(false);
    }
  }
  return { setTemplateFile, setLogoLightFile, setLogoDarkFile, setFontFiles, handleCreate };
}

export function useNewSlidePack(options: UseNewSlidePackOptions): {
  brandName: string;
  setBrandName: Dispatch<SetStateAction<string>>;
  footerText: string;
  setFooterText: Dispatch<SetStateAction<string>>;
  logoPosition: LogoPosition;
  setLogoPosition: Dispatch<SetStateAction<LogoPosition>>;
  isDefault: boolean;
  setIsDefault: Dispatch<SetStateAction<boolean>>;
  setTemplateFile: Dispatch<SetStateAction<File | null>>;
  setLogoLightFile: Dispatch<SetStateAction<File | null>>;
  setLogoDarkFile: Dispatch<SetStateAction<File | null>>;
  setFontFiles: Dispatch<SetStateAction<File[]>>;
  handleCreate: (e: FormEvent) => Promise<void>;
} {
  const [description, setDescription] = useState("");
  const [brandName, setBrandName] = useState("");
  const [footerText, setFooterText] = useState("");
  const [logoPosition, setLogoPosition] = useState<LogoPosition>("top_right");
  const [isDefault, setIsDefault] = useState(false);
  const { setTemplateFile, setLogoLightFile, setLogoDarkFile, setFontFiles, handleCreate } = usePackUpload({
    options,
    description,
    setDescription,
    brandName,
    setBrandName,
    footerText,
    setFooterText,
    logoPosition,
    isDefault,
    setIsDefault,
  });

  return {
    brandName,
    setBrandName,
    footerText,
    setFooterText,
    logoPosition,
    setLogoPosition,
    isDefault,
    setIsDefault,
    setTemplateFile,
    setLogoLightFile,
    setLogoDarkFile,
    setFontFiles,
    handleCreate,
  };
}
