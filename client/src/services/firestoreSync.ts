import {
  collection,
  doc,
  onSnapshot,
  query,
  setDoc,
  where,
  Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { BookingProfile, BookingRecord, NotificationSettings } from '../types/domain';

export function subscribeUserProfiles(
  uid: string,
  onData: (profiles: BookingProfile[]) => void
): Unsubscribe {
  const q = query(collection(db, 'profiles'), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<BookingProfile, 'id'>),
      }));
      onData(list);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'profiles')
  );
}

export async function saveProfileToFirestore(
  profile: Omit<BookingProfile, 'id'> & { id?: string }
): Promise<string> {
  const u = auth.currentUser;
  if (!u) throw new Error('Sign in required to save profile.');
  const id = profile.id || crypto.randomUUID();
  const now = new Date().toISOString();
  const payload = {
    ownerId: u.uid,
    profileName: profile.profileName.slice(0, 100),
    isDefault: Boolean(profile.isDefault),
    consentGiven: Boolean(profile.consentGiven),
    preferredDarshanTypes: (profile.preferredDarshanTypes || []).slice(0, 20),
    preferredSevas: (profile.preferredSevas || []).slice(0, 20),
    preferredDates: (profile.preferredDates || []).slice(0, 20),
    preferredTimeSlots: (profile.preferredTimeSlots || []).slice(0, 10),
    pilgrimCount: Math.max(1, Math.min(10, Math.round(profile.pilgrimCount || 2))),
    preferredReportingLocation: (profile.preferredReportingLocation || 'Tirumala / ATC').slice(0, 120),
    accommodationPreference: (profile.accommodationPreference || 'None').slice(0, 120),
    createdAt: now,
    updatedAt: now,
  };
  try {
    await setDoc(doc(db, 'profiles', id), payload, { merge: true });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `profiles/${id}`);
  }
}

export function subscribeUserBookings(
  uid: string,
  onData: (bookings: BookingRecord[]) => void
): Unsubscribe {
  const q = query(collection(db, 'bookings'), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<BookingRecord, 'id'>),
      }));
      onData(list);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'bookings')
  );
}

export async function saveBookingToFirestore(booking: BookingRecord): Promise<void> {
  const u = auth.currentUser;
  if (!u) return;
  const now = new Date().toISOString();
  const payload = {
    ownerId: u.uid,
    serviceId: booking.serviceId.slice(0, 80),
    serviceName: booking.serviceName.slice(0, 120),
    bookingReference: booking.bookingReference ? booking.bookingReference.slice(0, 80) : null,
    darshanOrSevaDate: booking.darshanOrSevaDate.slice(0, 40),
    reportingTime: booking.reportingTime ? booking.reportingTime.slice(0, 60) : null,
    reportingLocation: booking.reportingLocation ? booking.reportingLocation.slice(0, 120) : null,
    pilgrimCount: Math.max(1, Math.min(10, Math.round(booking.pilgrimCount || 1))),
    status: booking.status,
    paymentStatus: booking.paymentStatus,
    officialUrl: booking.officialUrl.startsWith('https://')
      ? booking.officialUrl.slice(0, 500)
      : 'https://ttdevasthanams.ap.gov.in/',
    confirmationNotes: booking.confirmationNotes ? booking.confirmationNotes.slice(0, 500) : null,
    createdAt: booking.updatedAt || now,
    updatedAt: now,
  };
  try {
    await setDoc(doc(db, 'bookings', booking.id), payload, { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `bookings/${booking.id}`);
  }
}

export async function saveNotificationSettingsToFirestore(settings: NotificationSettings): Promise<void> {
  const u = auth.currentUser;
  if (!u) return;
  const payload = {
    ownerId: u.uid,
    oneDayReminder: Boolean(settings.oneDayReminder),
    thirtyMinReminder: Boolean(settings.thirtyMinReminder),
    releaseLiveAlert: Boolean(settings.releaseLiveAlert),
    desktopEnabled: Boolean(settings.desktopEnabled),
    emailEnabled: Boolean(settings.emailEnabled),
    telegramEnabled: Boolean(settings.telegramEnabled),
    updatedAt: new Date().toISOString(),
  };
  try {
    await setDoc(doc(db, 'notificationSettings', u.uid), payload, { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `notificationSettings/${u.uid}`);
  }
}
