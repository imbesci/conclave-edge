import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, type ConnectorConfig } from "@/lib/api";
import { sourcesApi } from "@/lib/files/file-sources";
import { AdminConnectorsTab } from "../connectors/AdminConnectorsTab";
import "./setup";

vi.mock("@/lib/interface/confirm", () => ({ confirmDialog: vi.fn() }));

describe("dynamic MCP connectors", () => {
  beforeEach(() => {
    vi.spyOn(sourcesApi, "admin").mockResolvedValue({
      sources: [],
      groups: [],
      redirect_uri: "",
      folders_allowed: false,
    });
  });
  const sampleConnector = (more: Partial<ConnectorConfig> = {}): ConnectorConfig => ({
    server_id: "netsuite",
    display_name: "NetSuite ERP",
    url: "https://mcp.netsuite.example/mcp",
    description: "Vendor invoices and GL balances",
    instructions: "Verify PO match before posting.",
    access_mode: "read_write",
    auth_type: "bearer_secret",
    has_secret: true,
    secret_hint: "ns_1…99",
    catalog_tools: [
      { name: "list_invoices", description: "List open vendor invoices" },
      { name: "post_bill", description: "Post an approved bill" },
    ],
    catalog_version: 2,
    catalog_error: "",
    enabled: true,
    rollout_scope: "global",
    allowed_divisions: [],
    allowed_spaces: [],
    replay_safe_tools: ["netsuite.list_invoices"],
    timeout_seconds: 30,
    ...more,
  });

  it("creates a dynamic connector with access_mode, auth_type, and write-only bearer secret", async () => {
    const saveConn = vi.spyOn(api, "saveConnector").mockResolvedValue(sampleConnector());
    const setSec = vi.spyOn(api, "setConnectorSecret").mockResolvedValue({
      server_id: "netsuite",
      has_secret: true,
      secret_hint: "ns_1…99",
    });
    const onChanged = vi.fn();
    render(<AdminConnectorsTab connectors={[]} divisions={[]} spaces={[]} mayEdit onChanged={onChanged} />);

    fireEvent.click(screen.getByRole("button", { name: /Add connector/ }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "NetSuite" } });
    expect((screen.getByLabelText(/Short name/) as HTMLInputElement).value).toBe("netsuite");
    fireEvent.change(screen.getByLabelText(/Address/), {
      target: { value: "https://mcp.netsuite.example/mcp" },
    });
    fireEvent.change(screen.getByLabelText(/What it is for/), {
      target: { value: "Vendor invoices and GL balances" },
    });
    fireEvent.change(screen.getByLabelText(/Advice for agents/), {
      target: { value: "Verify PO match before posting." },
    });
    fireEvent.change(screen.getByLabelText(/What agents may do/), { target: { value: "read_write" } });
    fireEvent.change(screen.getByLabelText("Key"), { target: { value: "ns_1234567899" } });

    await act(async () => {
      fireEvent.submit(document.getElementById("conn-editor-form")!);
    });

    expect(saveConn).toHaveBeenCalledWith(
      expect.objectContaining({
        server_id: "netsuite",
        display_name: "NetSuite",
        url: "https://mcp.netsuite.example/mcp",
        description: "Vendor invoices and GL balances",
        instructions: "Verify PO match before posting.",
        access_mode: "read_write",
        auth_type: "bearer_secret",
      }),
    );
    expect(setSec).toHaveBeenCalledWith("netsuite", "ns_1234567899");
    expect(onChanged).toHaveBeenCalled();
  });

  it("renders catalog metadata, refreshes tools, and deletes custom connectors", async () => {
    const refresh = vi.spyOn(api, "refreshConnector").mockResolvedValue({
      ok: true,
      server_id: "netsuite",
      catalog_version: 3,
      tools: [
        { name: "list_invoices", description: "List open vendor invoices" },
        { name: "post_bill", description: "Post an approved bill" },
      ],
      catalog_synced_at: "2026-12-25T00:00:00Z",
      error: "",
    });
    const del = vi.spyOn(api, "deleteConnector").mockResolvedValue({ deleted: true, server_id: "netsuite" });
    const onChanged = vi.fn();

    render(
      <AdminConnectorsTab
        connectors={[sampleConnector()]}
        divisions={[]}
        spaces={[]}
        mayEdit
        onChanged={onChanged}
      />,
    );

    expect(screen.getByText("Reads and changes · Everybody · Shared key (ns_1…99) · 2 tools")).toBeTruthy();
    expect(screen.getByText(/netsuite\.list_invoices/)).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Refresh tools/ }));
    });
    expect(refresh).toHaveBeenCalledWith("netsuite");

    fireEvent.click(screen.getByRole("button", { name: /Edit/ }));
    expect((screen.getByRole("checkbox", { name: /list_invoices/ }) as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByText(/deletes the saved key/)).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: /Each person’s own key/ }));
    expect(screen.getByText(/deletes the saved key/)).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Delete connector/ }));
    });
    expect(del).toHaveBeenCalledWith("netsuite");
    expect(onChanged).toHaveBeenCalledTimes(2);
  });
});
