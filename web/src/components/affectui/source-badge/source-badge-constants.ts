import airtableSvg from "@/assets/sources/airtable.svg";
import boxSvg from "@/assets/sources/box.svg";
import confluenceSvg from "@/assets/sources/confluence.svg";
import databricksSvg from "@/assets/sources/databricks.svg";
import dropboxSvg from "@/assets/sources/dropbox.svg";
import figmaSvg from "@/assets/sources/figma.svg";
import githubSvg from "@/assets/sources/github.svg";
import googleCalendarSvg from "@/assets/sources/google-calendar.svg";
import googleDocsSvg from "@/assets/sources/google-docs.svg";
import googleDriveSvg from "@/assets/sources/google-drive.svg";
import googleGmailSvg from "@/assets/sources/google-gmail.svg";
import googleSheetsSvg from "@/assets/sources/google-sheets.svg";
import googleSvg from "@/assets/sources/google.svg";
import hubspotSvg from "@/assets/sources/hubspot.svg";
import jiraSvg from "@/assets/sources/jira.svg";
import linearSvg from "@/assets/sources/linear.svg";
import linkedinSvg from "@/assets/sources/linkedin.svg";
import microsoftExcelSvg from "@/assets/sources/microsoft-excel.svg";
import microsoftOnedriveSvg from "@/assets/sources/microsoft-onedrive.svg";
import microsoftOutlookSvg from "@/assets/sources/microsoft-outlook.svg";
import microsoftPowerpointSvg from "@/assets/sources/microsoft-powerpoint.svg";
import microsoftSharepointSvg from "@/assets/sources/microsoft-sharepoint.svg";
import microsoftTeamsSvg from "@/assets/sources/microsoft-teams.svg";
import microsoftWordSvg from "@/assets/sources/microsoft-word.svg";
import microsoftSvg from "@/assets/sources/microsoft.svg";
import notionSvg from "@/assets/sources/notion.svg";
import pdfSvg from "@/assets/sources/pdf.svg";
import postgresqlSvg from "@/assets/sources/postgresql.svg";
import pythonSvg from "@/assets/sources/python.svg";
import redditSvg from "@/assets/sources/reddit.svg";
import salesforceSvg from "@/assets/sources/salesforce.svg";
import slackSvg from "@/assets/sources/slack.svg";
import snowflakeSvg from "@/assets/sources/snowflake.svg";
import stripeSvg from "@/assets/sources/stripe.svg";
import wikipediaSvg from "@/assets/sources/wikipedia.svg";
import xSvg from "@/assets/sources/x.svg";
import youtubeSvg from "@/assets/sources/youtube.svg";
import type { KnownSourceProvider, BrandAssetEntry } from "./source-badge-types";

export const BRAND_ASSETS = new Map<KnownSourceProvider, BrandAssetEntry>([
  ["slack", { src: slackSvg, label: "Slack", tile: "light" }],
  ["x", { src: xSvg, label: "X", tile: "dark" }],
  ["notion", { src: notionSvg, label: "Notion", tile: "light" }],
  ["wikipedia", { src: wikipediaSvg, label: "Wikipedia", tile: "light" }],
  ["google", { src: googleSvg, label: "Google", tile: "light" }],
  ["google-drive", { src: googleDriveSvg, label: "Google Drive", tile: "light" }],
  ["gmail", { src: googleGmailSvg, label: "Gmail", tile: "light" }],
  ["google-calendar", { src: googleCalendarSvg, label: "Google Calendar", tile: "light" }],
  ["google-docs", { src: googleDocsSvg, label: "Google Docs", tile: "light" }],
  ["google-sheets", { src: googleSheetsSvg, label: "Google Sheets", tile: "light" }],
  ["microsoft", { src: microsoftSvg, label: "Microsoft 365", tile: "light" }],
  ["teams", { src: microsoftTeamsSvg, label: "Teams", tile: "light" }],
  ["onedrive", { src: microsoftOnedriveSvg, label: "OneDrive", tile: "light" }],
  ["sharepoint", { src: microsoftSharepointSvg, label: "SharePoint", tile: "light" }],
  ["outlook", { src: microsoftOutlookSvg, label: "Outlook", tile: "light" }],
  ["excel", { src: microsoftExcelSvg, label: "Excel", tile: "light" }],
  ["word", { src: microsoftWordSvg, label: "Word", tile: "light" }],
  ["powerpoint", { src: microsoftPowerpointSvg, label: "PowerPoint", tile: "light" }],
  ["github", { src: githubSvg, label: "GitHub", tile: "dark" }],
  ["linear", { src: linearSvg, label: "Linear", tile: "light" }],
  ["jira", { src: jiraSvg, label: "Jira", tile: "light" }],
  ["confluence", { src: confluenceSvg, label: "Confluence", tile: "light" }],
  ["figma", { src: figmaSvg, label: "Figma", tile: "light" }],
  ["salesforce", { src: salesforceSvg, label: "Salesforce", tile: "light" }],
  ["hubspot", { src: hubspotSvg, label: "HubSpot", tile: "light" }],
  ["snowflake", { src: snowflakeSvg, label: "Snowflake", tile: "light" }],
  ["databricks", { src: databricksSvg, label: "Databricks", tile: "light" }],
  ["postgresql", { src: postgresqlSvg, label: "PostgreSQL", tile: "light" }],
  ["airtable", { src: airtableSvg, label: "Airtable", tile: "light" }],
  ["dropbox", { src: dropboxSvg, label: "Dropbox", tile: "light" }],
  ["box", { src: boxSvg, label: "Box", tile: "light" }],
  ["python", { src: pythonSvg, label: "Python", tile: "light" }],
  ["reddit", { src: redditSvg, label: "Reddit", tile: "light" }],
  ["youtube", { src: youtubeSvg, label: "YouTube", tile: "light" }],
  ["linkedin", { src: linkedinSvg, label: "LinkedIn", tile: "light" }],
  ["stripe", { src: stripeSvg, label: "Stripe", tile: "light" }],
  ["pdf", { src: pdfSvg, label: "PDF", tile: "light" }],
]);
export const PROVIDER_ALIASES = new Map<string, KnownSourceProvider>([
  ["slack", "slack"],
  ["x", "x"],
  ["twitter", "x"],
  ["notion", "notion"],
  ["wikipedia", "wikipedia"],
  ["wiki", "wikipedia"],
  ["google", "google"],
  ["google-search", "google"],
  ["google-drive", "google-drive"],
  ["gdrive", "google-drive"],
  ["drive", "google-drive"],
  ["gmail", "gmail"],
  ["google-mail", "gmail"],
  ["google-calendar", "google-calendar"],
  ["gcal", "google-calendar"],
  ["calendar", "google-calendar"],
  ["google-docs", "google-docs"],
  ["gdocs", "google-docs"],
  ["google-sheets", "google-sheets"],
  ["gsheets", "google-sheets"],
  ["microsoft", "microsoft"],
  ["m365", "microsoft"],
  ["teams", "teams"],
  ["microsoft-teams", "teams"],
  ["onedrive", "onedrive"],
  ["microsoft-onedrive", "onedrive"],
  ["sharepoint", "sharepoint"],
  ["microsoft-sharepoint", "sharepoint"],
  ["outlook", "outlook"],
  ["microsoft-outlook", "outlook"],
  ["outlook-calendar", "outlook"],
  ["excel", "excel"],
  ["microsoft-excel", "excel"],
  ["xlsx", "excel"],
  ["xls", "excel"],
  ["word", "word"],
  ["microsoft-word", "word"],
  ["docx", "word"],
  ["doc", "word"],
  ["powerpoint", "powerpoint"],
  ["microsoft-powerpoint", "powerpoint"],
  ["pptx", "powerpoint"],
  ["ppt", "powerpoint"],
  ["github", "github"],
  ["gh", "github"],
  ["linear", "linear"],
  ["jira", "jira"],
  ["confluence", "confluence"],
  ["figma", "figma"],
  ["salesforce", "salesforce"],
  ["sfdc", "salesforce"],
  ["hubspot", "hubspot"],
  ["snowflake", "snowflake"],
  ["databricks", "databricks"],
  ["postgres", "postgresql"],
  ["postgresql", "postgresql"],
  ["pg", "postgresql"],
  ["sql", "postgresql"],
  ["airtable", "airtable"],
  ["dropbox", "dropbox"],
  ["box", "box"],
  ["python", "python"],
  ["py", "python"],
  ["reddit", "reddit"],
  ["youtube", "youtube"],
  ["linkedin", "linkedin"],
  ["stripe", "stripe"],
  ["pdf", "pdf"],
  ["bloomberg", "bloomberg"],
  ["bloomberg-mcp", "bloomberg"],
  ["sec", "sec"],
  ["edgar", "sec"],
  ["store1", "store1"],
  ["warehouse", "store1"],
  ["docs", "docs"],
  ["research", "docs"],
  ["crm", "crm"],
  ["client-notes", "crm"],
  ["room-files", "room_files"],
  ["room-file", "room_files"],
  ["memory", "memory"],
  ["grids", "grids"],
  ["conclave", "conclave"],
  ["grid", "grids"],
  ["artifacts", "artifacts"],
  ["artifact", "artifacts"],
  ["sandbox", "sandbox"],
  ["diagrams", "diagrams"],
  ["diagram", "diagrams"],
  ["actions", "actions"],
  ["email", "email"],
  ["folder", "folder"],
  ["csv", "csv"],
  ["web", "web"],
]);
export const GENERIC_PROVIDERS = new Set<KnownSourceProvider>(["web", "google"]);
export const AMBIGUOUS_IN_COMPOUND = new Set<string>([
  "linear",
  "word",
  "box",
  "drive",
  "wiki",
  "calendar",
  "grid",
  "docs",
  "doc",
  "sql",
  "pg",
  "py",
  "gh",
  "x",
]);
const GOOGLE_HOST_RE =
  /^(?:(?:www|news|scholar|cloud|search|maps|books|patents)\.)?google\.(?:com|co\.(?:uk|jp|in|kr|za|nz|id|il|th)|com\.(?:au|br|mx|ar|tr|sg|hk|tw|my|ph|vn|ua|co|pe|eg|sa|ng|pk|bd)|ca|de|fr|es|it|nl|be|ch|at|se|no|dk|fi|pl|pt|ie|cz|gr|hu|ro|sk|bg|hr|si|lt|lv|ee|is|lu|ae|cl|ru)$/i;
export const DOMAIN_RULES: Array<[RegExp, KnownSourceProvider]> = [
  [/(^|\.)slack\.com$/i, "slack"],
  [/(^|\.)(x|twitter)\.com$/i, "x"],
  [/(^|\.)notion\.(so|site)$/i, "notion"],
  [/(^|\.)wikipedia\.org$/i, "wikipedia"],
  [/(^|\.)drive\.google\.com$/i, "google-drive"],
  [/(^|\.)mail\.google\.com$/i, "gmail"],
  [/(^|\.)calendar\.google\.com$/i, "google-calendar"],
  [/(^|\.)docs\.google\.com$/i, "google-docs"],
  [/(^|\.)sheets\.google\.com$/i, "google-sheets"],
  [GOOGLE_HOST_RE, "google"],
  [/(^|\.)teams\.microsoft\.com$/i, "teams"],
  [/(^|\.)sharepoint\.com$/i, "sharepoint"],
  [/(^|\.)onedrive\.(live\.com|com)$/i, "onedrive"],
  [/(^|\.)outlook\.(office|office365|live)\.com$/i, "outlook"],
  [/(^|\.)microsoft\.com$/i, "microsoft"],
  [/(^|\.)github\.com$/i, "github"],
  [/(^|\.)linear\.app$/i, "linear"],
  [/(^|\.)atlassian\.net$/i, "jira"],
  [/(^|\.)figma\.com$/i, "figma"],
  [/(^|\.)(salesforce|force)\.com$/i, "salesforce"],
  [/(^|\.)hubspot\.com$/i, "hubspot"],
  [/(^|\.)snowflake(computing)?\.com$/i, "snowflake"],
  [/(^|\.)databricks\.com$/i, "databricks"],
  [/(^|\.)airtable\.com$/i, "airtable"],
  [/(^|\.)dropbox\.com$/i, "dropbox"],
  [/(^|\.)box\.com$/i, "box"],
  [/(^|\.)reddit\.com$/i, "reddit"],
  [/(^|\.)(youtube\.com|youtu\.be)$/i, "youtube"],
  [/(^|\.)linkedin\.com$/i, "linkedin"],
  [/(^|\.)stripe\.com$/i, "stripe"],
  [/(^|\.)bloomberg\.com$/i, "bloomberg"],
  [/(^|\.)sec\.gov$/i, "sec"],
];
export const EXT_MAP = new Map<string, KnownSourceProvider>([
  ["pdf", "pdf"],
  ["xlsx", "excel"],
  ["xls", "excel"],
  ["xlsm", "excel"],
  ["docx", "word"],
  ["doc", "word"],
  ["pptx", "powerpoint"],
  ["ppt", "powerpoint"],
  ["csv", "csv"],
  ["tsv", "csv"],
  ["py", "python"],
  ["sql", "postgresql"],
]);
