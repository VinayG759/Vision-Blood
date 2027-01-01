import { QRCodeSVG } from "qrcode.react";
import { PLACES, type PlaceId } from "../data/places";
import type { RoomLine } from "../room/alarm";
import "./codes.css";

/** A place's staff screen, in this visitor's own room. */
export const deskLink = (address: string, room: Pick<RoomLine, "code" | "visit">) => `${new URL("/", address)}?desk&room=${room.code}&visit=${room.visit}`;

/** Opens another place's staff screen in this visitor's own room: scanned with a phone, or pressed for a second window. */
export function Codes({ sites, room }: { sites: [PlaceId, string][]; room: RoomLine }) {
  return (
    <ul className="codes">
      {sites.map(([id, address]) => {
        const link = deskLink(address, room);
        return (
          <li key={id}>
            <a href={link} target="_blank" rel="noopener" aria-label={`Open ${PLACES[id].name}`}>
              <QRCodeSVG value={link} size={132} bgColor="transparent" fgColor="#0b1e2d" marginSize={0} aria-hidden="true" />
              <span><strong>{PLACES[id].name}</strong>Scan it, or press to open</span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}
