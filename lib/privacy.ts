import type { DeliveryRequest, LngLat } from "./types";

export interface Handshake {
  senderAccepted: boolean;
  driverAccepted: boolean;
  /** Owner of the leg this request is matched to, if any. */
  matchedDriverId: string | null;
}

export interface RequestView {
  id: string;
  zoneFrom: string;
  zoneTo: string;
  payloadKg: number;
  /** null while the row is locked behind the blind-privacy handshake. */
  exact: null | {
    pickup: LngLat;
    dropoff: LngLat;
    pickupLabel: string;
    dropoffLabel: string;
    handlingNote: string;
  };
}

/**
 * Client-side mirror of the `reveal_exact_coords_only_to_owner_or_accepted_driver`
 * RLS policy in migrations/. Exact data is visible to the sender, or to the matched
 * driver once BOTH sides accepted. Everyone else (rivals) only sees zone labels.
 */
export function canSeeExact(viewerId: string | null, req: DeliveryRequest, hs: Handshake): boolean {
  if (viewerId === null) return false;
  if (viewerId === req.ownerId) return true;
  return hs.senderAccepted && hs.driverAccepted && hs.matchedDriverId === viewerId;
}

export function viewRequest(
  viewerId: string | null,
  req: DeliveryRequest,
  zones: { zoneFrom: string; zoneTo: string },
  hs: Handshake,
): RequestView {
  return {
    id: req.id,
    zoneFrom: zones.zoneFrom,
    zoneTo: zones.zoneTo,
    payloadKg: req.payloadKg,
    exact: canSeeExact(viewerId, req, hs)
      ? {
          pickup: req.pickup,
          dropoff: req.dropoff,
          pickupLabel: req.pickupLabel,
          dropoffLabel: req.dropoffLabel,
          handlingNote: req.handlingNote,
        }
      : null,
  };
}
