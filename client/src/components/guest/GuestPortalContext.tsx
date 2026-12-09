import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../lib/api';
import { supabase } from '../../lib/supabaseClient';
import { to11Digits } from '../../lib/format';
import { getManilaTodayISO } from '../../lib/offeringSpecs';
import { isCottageLike, roomPhotoOrStandIn } from '../../lib/images';
import { FALLBACK_ROOMS, fetchBookableRooms, type Room } from '../../lib/guestRooms';
import {
  GUEST_BOOKINGS_STORAGE_KEY,
  PREVIEW_SCOPE,
  accountScopeFor,
  clearPreviewData,
  createSampleAccount,
  emptyProfile,
  loadGuestAccount,
  mapReservationRow,
  saveGuestAccount,
  splitName,
  type GuestAccount,
  type GuestBooking,
  type GuestPaymentMethod,
  type GuestProfile,
  type GuestRequest,
  type GuestTicket,
} from '../../lib/guestPortal';

export type PortalMode = 'preview' | 'account';

export const PROBLEM_TOPIC = 'Problem during my stay';

export interface RoomSnapshot {
  name: string;
  category: string;
  image: string;
  capacity: number;
}

export interface NewPaymentMethod {
  type: GuestPaymentMethod['type'];
  label: string;
  brand?: string;
  holder: string;
  last4: string;
  expiry?: string;
  makeDefault: boolean;
}

export interface GuestPortalValue {
  mode: PortalMode;
  today: string;
  account: GuestAccount;
  displayName: string;
  firstName: string;
  initials: string;
  bookings: GuestBooking[];
  loading: boolean;
  liveRooms: boolean;
  roomFor: (booking: GuestBooking) => RoomSnapshot;
  cancelBooking: (booking: GuestBooking) => Promise<void>;
  saveProfile: (patch: Partial<GuestProfile>) => Promise<void>;
  addPaymentMethod: (input: NewPaymentMethod) => void;
  removePaymentMethod: (id: string) => void;
  setDefaultPaymentMethod: (id: string) => void;
  tickets: GuestTicket[];
  /** Files a ticket for one of the guest's own bookings. Throws with a plain message when the server refuses. */
  fileTicket: (input: { bookingId: string; topic: string; subject: string; message: string; priority: 'normal' | 'urgent' }) => Promise<GuestTicket>;
  rateTicket: (id: string, rating: number, feedback: string) => Promise<void>;
  reopenTicket: (id: string) => Promise<void>;
  changePassword?: (password: string) => Promise<void>;
  signOut?: () => Promise<void>;
  resetPreview: () => void;
}

const GuestPortalContext = createContext<GuestPortalValue | null>(null);

function resolveAccount(scope: string, signedIn: boolean, customerProfile: any): GuestAccount {
  const stored = loadGuestAccount(scope);
  if (!signedIn) {
    if (stored) return stored;
    return createSampleAccount();
  }
  // Signed-in residents: name, email, and phone come from their account; the rest stays on this device.
  const base: GuestAccount = stored || {
    isSample: false,
    profile: { ...emptyProfile(), memberSince: customerProfile?.created_at || new Date().toISOString() },
    payments: [],
    requests: [],
  };
  const names = splitName(customerProfile?.full_name || '');
  return {
    ...base,
    isSample: false,
    profile: {
      ...base.profile,
      firstName: customerProfile?.first_name || names.first || base.profile.firstName,
      lastName: customerProfile?.last_name || names.last || base.profile.lastName,
      email: customerProfile?.email || base.profile.email,
      phone: customerProfile?.phone ? to11Digits(customerProfile.phone) : base.profile.phone,
    },
  };
}

export function GuestPortalProvider({ children }: { children: ReactNode }) {
  const { customerSession, customerProfile, updateProfile, updatePassword, signOutCustomer } = useAuth();
  const signedIn = Boolean(customerSession && customerProfile);
  const mode: PortalMode = signedIn ? 'account' : 'preview';
  const scope = signedIn ? accountScopeFor(customerProfile) : PREVIEW_SCOPE;
  const profileId = String(customerProfile?.id || '');
  const profileEmail = String(customerProfile?.email || '').trim().toLowerCase();
  const today = useMemo(() => getManilaTodayISO(), []);

  const [account, setAccount] = useState<GuestAccount>(() => resolveAccount(scope, signedIn, customerProfile));
  const [rooms, setRooms] = useState<Room[]>([]);
  const [roomsReady, setRoomsReady] = useState(false);
  const [liveRooms, setLiveRooms] = useState(false);
  const [bookings, setBookings] = useState<GuestBooking[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setAccount(resolveAccount(scope, signedIn, customerProfile));
  }, [scope, signedIn, customerProfile]);

  const commitAccount = useCallback(
    (next: GuestAccount) => {
      setAccount(next);
      saveGuestAccount(scope, next);
    },
    [scope]
  );

  const loadRooms = useCallback(async () => {
    try {
      const live = await fetchBookableRooms();
      setRooms(live);
      setLiveRooms(live.length > 0);
    } catch {
      setRooms([]);
      setLiveRooms(false);
    } finally {
      setRoomsReady(true);
    }
  }, []);

  const loadBookings = useCallback(
    async (roomList: Room[]) => {
      if (signedIn) {
        let rows: any[] = [];
        try {
          const result = await api.myReservations();
          rows = Array.isArray(result) ? result : [];
        } catch {
          rows = [];
        }
        // The query must strictly isolate this resident's reservations from Supabase.
        const mine = rows.filter((row) => {
          const rowEmail = String(row.email || row.guest_email || '').trim().toLowerCase();
          return (profileId && String(row.guest_id || '') === profileId) || (profileEmail && rowEmail === profileEmail);
        });
        const fromAccount = mine.map((row) => mapReservationRow(row, roomList));
        setBookings(fromAccount);
      } else {
        setBookings([]);
      }
      setLoading(false);
    },
    [signedIn, profileId, profileEmail]
  );

  // Latest values for realtime and storage listeners.
  const roomsRef = useRef(rooms);
  roomsRef.current = rooms;
  const loadBookingsRef = useRef(loadBookings);
  loadBookingsRef.current = loadBookings;

  useEffect(() => {
    // Purge any phantom/device-only test bookings from local storage on mount
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.removeItem(GUEST_BOOKINGS_STORAGE_KEY);
      }
    } catch {}
    loadRooms();
  }, [loadRooms]);

  useEffect(() => {
    if (roomsReady) loadBookings(rooms);
  }, [roomsReady, rooms, loadBookings]);

  useEffect(() => {
    let timer: number | undefined;
    const scheduleReload = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => loadBookingsRef.current(roomsRef.current), 400);
    };
    const channel = supabase
      .channel(`guest-portal-${scope}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reservations' }, scheduleReload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rooms' }, () => loadRooms())
      .subscribe();
    // Bookings made in another tab (for example on the landing page) show up straight away.
    const onStorage = (event: StorageEvent) => {
      if (event.key === GUEST_BOOKINGS_STORAGE_KEY) scheduleReload();
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        loadRooms();
        scheduleReload();
      }
    };
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearTimeout(timer);
      supabase.removeChannel(channel);
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [scope, loadRooms]);

  const roomFor = useCallback(
    (booking: GuestBooking): RoomSnapshot => {
      const room = rooms.find((r) => String(r.id) === String(booking.roomId));
      const name = room?.name || booking.roomName;
      const category = room?.category || booking.roomCategory;
      const isCottage = isCottageLike({ offering_type: room?.offering_type, category, name });
      return {
        name,
        category,
        image: roomPhotoOrStandIn(room?.image_url || booking.roomImage, name, category, isCottage),
        capacity: Number(room?.capacity) || booking.roomCapacity,
      };
    },
    [rooms]
  );

  const cancelBooking = useCallback(async (booking: GuestBooking) => {
    if (booking.dbId) {
      await api.cancelReservation(booking.dbId);
    }
    const matches = (b: GuestBooking) => b.id === booking.id || Boolean(booking.dbId && b.dbId === booking.dbId);
    const markCancelled = (b: GuestBooking): GuestBooking => (matches(b) ? { ...b, status: 'cancelled' } : b);
    setBookings((list) => list.map(markCancelled));
  }, []);

  const saveProfile = useCallback(
    async (patch: Partial<GuestProfile>) => {
      const nextProfile = { ...account.profile, ...patch };
      const touchesAccount = 'firstName' in patch || 'lastName' in patch || 'phone' in patch;
      if (signedIn && touchesAccount) {
        await updateProfile({
          first_name: nextProfile.firstName.trim(),
          last_name: nextProfile.lastName.trim(),
          full_name: `${nextProfile.firstName} ${nextProfile.lastName}`.trim(),
          phone: nextProfile.phone,
        });
      }
      commitAccount({ ...account, isSample: false, profile: nextProfile });
    },
    [account, signedIn, updateProfile, commitAccount]
  );

  const addPaymentMethod = useCallback(
    (input: NewPaymentMethod) => {
      const makeDefault = input.makeDefault || account.payments.length === 0;
      const method: GuestPaymentMethod = {
        id: `pm-${Date.now().toString(36)}`,
        type: input.type,
        label: input.label,
        brand: input.brand,
        holder: input.holder.trim(),
        last4: input.last4,
        expiry: input.expiry,
        isDefault: makeDefault,
        addedAt: new Date().toISOString(),
      };
      const existing = makeDefault ? account.payments.map((p) => ({ ...p, isDefault: false })) : account.payments;
      commitAccount({ ...account, isSample: false, payments: [...existing, method] });
    },
    [account, commitAccount]
  );

  const removePaymentMethod = useCallback(
    (id: string) => {
      const remaining = account.payments.filter((p) => p.id !== id);
      if (remaining.length && !remaining.some((p) => p.isDefault)) {
        remaining[0] = { ...remaining[0], isDefault: true };
      }
      commitAccount({ ...account, isSample: false, payments: remaining });
    },
    [account, commitAccount]
  );

  const setDefaultPaymentMethod = useCallback(
    (id: string) => {
      commitAccount({ ...account, isSample: false, payments: account.payments.map((p) => ({ ...p, isDefault: p.id === id })) });
    },
    [account, commitAccount]
  );

  const [tickets, setTickets] = useState<GuestTicket[]>([]);

  const loadTickets = useCallback(async () => {
    if (!signedIn) {
      setTickets([]);
      return;
    }
    try {
      setTickets(await api.myTickets());
    } catch {
      // The list stays as it was; the Help page shows what it has.
    }
  }, [signedIn]);

  useEffect(() => {
    loadTickets();
  }, [loadTickets]);

  const fileTicket = useCallback(
    async ({ bookingId, topic, subject, message, priority }: { bookingId: string; topic: string; subject: string; message: string; priority: 'normal' | 'urgent' }) => {
      if (!signedIn) {
        throw new Error('Sign in to your guest account before filing a ticket.');
      }
      const isOther = bookingId === '__others__' || !bookingId;
      const booking = isOther ? undefined : bookings.find((b) => b.id === bookingId);
      if (!isOther && !booking?.dbId) {
        throw new Error('Tickets can only be filed for a booking made on your account, or choose Others.');
      }
      const ticket = (await api.createTicket({
        reservation_id: isOther ? null : booking!.dbId!,
        booking_code: isOther ? null : booking!.reference,
        is_other: isOther,
        category: topic,
        priority,
        subject: subject.trim(),
        details: message.trim(),
      })) as GuestTicket;
      if (!isOther && booking?.dbId && topic === PROBLEM_TOPIC) {
        try {
          await api.fileDispute({
            reservation_id: booking.dbId,
            category: topic,
            description: `${ticket.tracking_id}: ${message.trim()}`,
          });
          setBookings((list) => list.map((b) => (b.id === booking.id ? { ...b, status: 'disputed' } : b)));
        } catch (err) {
          console.warn('[Disputes] The booking could not be flagged as disputed:', err);
        }
      }
      await loadTickets();
      return ticket;
    },
    [bookings, signedIn, loadTickets]
  );

  const rateTicket = useCallback(
    async (id: string, rating: number, feedback: string) => {
      await api.rateTicket(id, rating, feedback);
      await loadTickets();
    },
    [loadTickets]
  );

  const reopenTicket = useCallback(
    async (id: string) => {
      await api.reopenTicket(id);
      await loadTickets();
    },
    [loadTickets]
  );

  const resetPreview = useCallback(() => {
    clearPreviewData();
    const empty = createSampleAccount();
    saveGuestAccount(PREVIEW_SCOPE, empty);
    setAccount(empty);
    setBookings([]);
  }, []);

  const value = useMemo<GuestPortalValue>(() => {
    const { firstName, lastName, email } = account.profile;
    const displayName = `${firstName} ${lastName}`.trim() || (email ? email.split('@')[0] : '') || 'Guest';
    const initials =
      displayName
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0])
        .join('')
        .toUpperCase() || 'G';
    return {
      mode,
      today,
      account,
      displayName,
      firstName: firstName || displayName.split(' ')[0],
      initials,
      bookings,
      loading,
      liveRooms,
      roomFor,
      cancelBooking,
      saveProfile,
      addPaymentMethod,
      removePaymentMethod,
      setDefaultPaymentMethod,
      tickets,
      fileTicket,
      rateTicket,
      reopenTicket,
      changePassword: signedIn
        ? async (password: string) => {
            await updatePassword(password);
          }
        : undefined,
      signOut: signedIn
        ? async () => {
            await signOutCustomer();
          }
        : undefined,
      resetPreview,
    };
  }, [
    mode,
    today,
    account,
    bookings,
    loading,
    liveRooms,
    roomFor,
    cancelBooking,
    saveProfile,
    addPaymentMethod,
    removePaymentMethod,
    setDefaultPaymentMethod,
    tickets,
    fileTicket,
    rateTicket,
    reopenTicket,
    signedIn,
    updatePassword,
    signOutCustomer,
    resetPreview,
  ]);

  return <GuestPortalContext.Provider value={value}>{children}</GuestPortalContext.Provider>;
}

export function useGuestPortal(): GuestPortalValue {
  const ctx = useContext(GuestPortalContext);
  if (!ctx) throw new Error('useGuestPortal must be used inside GuestPortalProvider');
  return ctx;
}
