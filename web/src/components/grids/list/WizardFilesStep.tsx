import type { Space, Person } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { Dispatch, SetStateAction } from "react";
import { GRID_INPUT, QUEUE_BOX, QUEUE_ROW } from "../shared/grid-styles";

type WizardFilesStepProps = {
  activeSpaces: Space[];
  roomMode: "existing" | "new";
  setRoomMode: Dispatch<SetStateAction<"existing" | "new">>;
  memberSearch: string;
  setMemberSearch: Dispatch<SetStateAction<string>>;
  peopleList: Person[];
  chosenSpaceId: string;
  setChosenSpaceId: Dispatch<SetStateAction<string>>;
  newRoomName: string;
  setNewRoomName: Dispatch<SetStateAction<string>>;
  newRoomMembers: string[];
  setNewRoomMembers: Dispatch<SetStateAction<string[]>>;
};

type WizardRoomFieldsProps = {
  memberSearch: string;
  setMemberSearch: Dispatch<SetStateAction<string>>;
  peopleList: Person[];
  newRoomName: string;
  setNewRoomName: Dispatch<SetStateAction<string>>;
  newRoomMembers: string[];
  setNewRoomMembers: Dispatch<SetStateAction<string[]>>;
};

function WizardRoomFields({
  memberSearch,
  setMemberSearch,
  peopleList,
  newRoomName,
  setNewRoomName,
  newRoomMembers,
  setNewRoomMembers,
}: WizardRoomFieldsProps) {
  return (
    <div className="flex flex-col gap-3">
      <div>
        <label className="lbl block mb-1">Private room name</label>
        <input
          className={GRID_INPUT}
          value={newRoomName}
          maxLength={120}
          placeholder="e.g. Project Falcon Data Room"
          onChange={(e) => setNewRoomName(e.target.value)}
        />
      </div>
      <div>
        <label className="lbl block mb-1">
          Invite colleagues now (optional — adding people before uploading lets them see every file)
        </label>
        <input
          className={GRID_INPUT}
          value={memberSearch}
          placeholder="Search people…"
          onChange={(e) => setMemberSearch(e.target.value)}
        />
        <div className={cn(QUEUE_BOX, "mt-1.5 max-h-[160px]")}>
          {peopleList.map((p) => {
            const checked = newRoomMembers.includes(p.principal_id);
            return (
              <label key={p.principal_id} className={cn(QUEUE_ROW, "cursor-pointer")}>
                <span className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setNewRoomMembers((prev) =>
                        checked ? prev.filter((id) => id !== p.principal_id) : [...prev, p.principal_id],
                      )
                    }
                  />
                  <span>{p.display_name}</span>
                </span>
                <span className="lbl">{p.principal_id}</span>
              </label>
            );
          })}
          {peopleList.length === 0 && <div className="lbl p-2.5">No matching people found.</div>}
        </div>
      </div>
    </div>
  );
}

export function WizardFilesStep({
  activeSpaces,
  roomMode,
  setRoomMode,
  memberSearch,
  setMemberSearch,
  peopleList,
  chosenSpaceId,
  setChosenSpaceId,
  newRoomName,
  setNewRoomName,
  newRoomMembers,
  setNewRoomMembers,
}: WizardFilesStepProps) {
  return (
    <>
      <div className="tab-strip compact self-start">
        <button
          type="button"
          className={cn(roomMode === "existing" && "on")}
          onClick={() => setRoomMode("existing")}
        >
          Use an existing space
        </button>
        <button type="button" className={cn(roomMode === "new" && "on")} onClick={() => setRoomMode("new")}>
          Create a new private room
        </button>
      </div>

      {roomMode === "existing" ? (
        <div className="flex flex-col gap-2">
          <label className="lbl" htmlFor="wizard-space-select">
            Files and answers stay within the chosen space&apos;s membership and access rules.
          </label>
          <select
            id="wizard-space-select"
            className="grids-select"
            value={chosenSpaceId}
            onChange={(e) => setChosenSpaceId(e.target.value)}
          >
            <option value="">Select a space…</option>
            {activeSpaces.map((s) => (
              <option key={s.space_id} value={s.space_id}>
                {s.name} (
                {s.kind === "division" ? "Division" : s.kind === "private" ? "Private room" : "Personal"})
              </option>
            ))}
          </select>
        </div>
      ) : (
        <WizardRoomFields
          memberSearch={memberSearch}
          setMemberSearch={setMemberSearch}
          peopleList={peopleList}
          newRoomName={newRoomName}
          setNewRoomName={setNewRoomName}
          newRoomMembers={newRoomMembers}
          setNewRoomMembers={setNewRoomMembers}
        />
      )}
    </>
  );
}
