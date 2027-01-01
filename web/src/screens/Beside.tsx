import { X } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { PLACES, type PlaceId } from "../data/places";
import type { RoomLine } from "../room/alarm";
import { deskLink } from "./Codes";
import "./beside.css";

const ROOMY = "(min-width: 1100px)";
const onResize = (changed: () => void) => {
  const roomy = window.matchMedia?.(ROOMY);
  roomy?.addEventListener("change", changed);
  return () => roomy?.removeEventListener("change", changed);
};
/** The window has room for two screens. */
export const useWide = () => useSyncExternalStore(onResize, () => Boolean(window.matchMedia?.(ROOMY).matches));

export interface BesideProps {
  /** Shown until somebody is told. */
  nearest: PlaceId;
  /** Whose screen must ring now. */
  told?: PlaceId;
  addresses: Partial<Record<PlaceId, string>>;
  room: Pick<RoomLine, "code" | "visit">;
  onClose: () => void;
}

/** The other side of the emergency: that place's own site in a frame, so its own agent and storage do the work.
 *  The last place that was told stays, so its ending can be read. */
export function Beside({ nearest, told, addresses, room, onClose }: BesideProps) {
  const [last, setLast] = useState(told ?? nearest);
  if (told && told !== last) setLast(told);
  const { name } = PLACES[last], link = `${deskLink(addresses[last]!, room)}&beside`;
  return (
    <aside className="beside" aria-label="The other side">
      <div className="beside-bar">
        <p role="status">{`${name}’s own site. You play its staff.`}</p>
        <button onClick={onClose}><X size={19} aria-hidden="true" />Close</button>
      </div>
      <iframe key={link} src={link} title={name} allow="autoplay; screen-wake-lock" />
    </aside>
  );
}
