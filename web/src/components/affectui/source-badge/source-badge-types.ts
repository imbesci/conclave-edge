import type { ReactNode } from "react";

export type KnownSourceProvider =
  | "slack"
  | "x"
  | "notion"
  | "wikipedia"
  | "google"
  | "google-drive"
  | "gmail"
  | "google-calendar"
  | "google-docs"
  | "google-sheets"
  | "microsoft"
  | "teams"
  | "onedrive"
  | "sharepoint"
  | "outlook"
  | "excel"
  | "word"
  | "powerpoint"
  | "github"
  | "linear"
  | "jira"
  | "confluence"
  | "figma"
  | "salesforce"
  | "hubspot"
  | "snowflake"
  | "databricks"
  | "postgresql"
  | "airtable"
  | "dropbox"
  | "box"
  | "python"
  | "reddit"
  | "youtube"
  | "linkedin"
  | "stripe"
  | "pdf"
  | "bloomberg"
  | "sec"
  | "store1"
  | "docs"
  | "crm"
  | "room_files"
  | "memory"
  | "grids"
  | "conclave"
  | "artifacts"
  | "sandbox"
  | "diagrams"
  | "actions"
  | "email"
  | "folder"
  | "csv"
  | "web";

export type SourceProviderId = KnownSourceProvider | (string & {});
export type BrandAssetEntry = {
  src: string;
  label: string;
  tile: "light" | "dark";
};
export type ResolveSourceInput = {
  provider?: SourceProviderId;
  url?: string;
  domain?: string;
  filename?: string;
  mimeType?: string;
};
export type SourceBadgeSize = "xs" | "sm" | "md";
export type SourceChipItem = ResolveSourceInput & {
  id: string;
  title: string;
  providerName?: string;
  imageUrl?: string;
  icon?: ReactNode;
  meta?: string;
};
