import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { closingApi } from "@/lib/account/access";
import * as confirm from "@/lib/interface/confirm";
import { ClosedRooms } from "./ClosedRooms";

const settle = () => act(async () => void (await Promise.resolve()));

it("asks before it changes how long closed rooms are kept", async () => {
  vi.spyOn(closingApi, "rooms").mockResolvedValue({ keep_days: null, rooms: [] });
  const keep = vi.spyOn(closingApi, "keep").mockResolvedValue({} as never);
  const ask = vi.spyOn(confirm, "confirmDialog").mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  render(<ClosedRooms />);
  await settle();
  const pick = () => fireEvent.change(screen.getByRole("combobox"), { target: { value: "365" } });
  pick();
  await settle();
  expect(ask).toHaveBeenCalledTimes(1);
  expect(keep).not.toHaveBeenCalled();
  pick();
  await settle();
  expect(keep).toHaveBeenCalledWith(365);
});
