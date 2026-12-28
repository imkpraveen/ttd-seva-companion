import React, { useCallback, useEffect, useState } from 'react';
import {
  CalendarMonth,
  Dashboard as DashboardIcon,
  History,
  NotificationsActive,
  Person,
  Refresh,
  Security,
  VerifiedUser,
  Launch,
  Add,
  CheckCircle,
  Schedule,
  TempleHindu,
} from '@mui/icons-material';
import {
  Alert,
  AppBar,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  Chip,
  Container,
  Divider,
  Drawer,
  FormControlLabel,
  Grid2 as Grid,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Snackbar,
  Stack,
  Switch,
  Tab,
  Tabs,
  TextField,
  Toolbar,
  Typography,
} from '@mui/material';
import { AgentBar } from './components/AgentBar';
import { BookingAssistantDialog } from './components/BookingAssistantDialog';
import { ReleaseCalendarView } from './components/ReleaseCalendarView';
import { api } from './services/api';
import {
  BookingProfile,
  BookingRecord,
  GuidedBookingSession,
  NotificationItem,
  NotificationSettings,
  ReleaseAnnouncement,
  SourceCheckStatus,
  TTDServiceItem,
  WorkerHealth,
} from './types/domain';

const DRAWER_WIDTH = 248;

const NAV_ITEMS = [
  { label: 'Dashboard', icon: <DashboardIcon /> },
  { label: 'Release Calendar', icon: <CalendarMonth /> },
  { label: 'My Preferences', icon: <Person /> },
  { label: 'Booking History', icon: <History /> },
  { label: 'Notification Settings', icon: <NotificationsActive /> },
  { label: 'Source Verification', icon: <VerifiedUser /> },
];

export default function App() {
  const [activeTab, setActiveTab] = useState(0);
  const [releases, setReleases] = useState<ReleaseAnnouncement[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [profiles, setProfiles] = useState<BookingProfile[]>([]);
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [sources, setSources] = useState<SourceCheckStatus[]>([]);
  const [services, setServices] = useState<TTDServiceItem[]>([]);
  const [notifSettings, setNotifSettings] = useState<NotificationSettings | null>(null);
  const [workerHealth, setWorkerHealth] = useState<WorkerHealth | null>(null);

  const [checking, setChecking] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Booking Assistant Dialog
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [activeSession, setActiveSession] = useState<GuidedBookingSession | null>(null);

  // Profile Form State
  const [profileName, setProfileName] = useState('Family Pilgrimage Profile');
  const [pilgrimCount, setPilgrimCount] = useState(2);
  const [preferredDates, setPreferredDates] = useState('2027-02-15');
  const [preferredTimeSlots, setPreferredTimeSlots] = useState('10:00 AM - 12:00 PM IST');
  const [reportingLocation, setReportingLocation] = useState('Tirumala / ATC');
  const [accommodationPref, setAccommodationPref] = useState('Tirumala Cottage (₹1000)');
  const [selectedDarshans, setSelectedDarshans] = useState<string[]>(['₹300 Special Entry Darshan']);
  const [selectedSevas, setSelectedSevas] = useState<string[]>(['Suprabhatam', 'Kalyanotsavam']);
  const [consentGiven, setConsentGiven] = useState(true);

  // Booking History Filter
  const [historyFilter, setHistoryFilter] = useState('all');

  const loadAll = useCallback(async () => {
    const [rel, notifs, profs, bks, srcs, svcs, nSet, health] = await Promise.all([
      api.getReleases(),
      api.getNotifications(),
      api.getProfiles(),
      api.getBookings(),
      api.getSources(),
      api.getServices(),
      api.getNotificationSettings(),
      api.getHealth(),
    ]);
    setReleases(rel);
    setNotifications(notifs);
    setProfiles(profs);
    setBookings(bks);
    setSources(srcs);
    setServices(svcs);
    setNotifSettings(nSet);
    setWorkerHealth(health.worker);
  }, []);

  useEffect(() => {
    loadAll().catch((err) => setToast(err.message));

    const es = new EventSource('/api/notifications/stream');
    es.onmessage = (ev) => {
      try {
        const item = JSON.parse(ev.data) as NotificationItem;
        setToast(item.title);
        if ('Notification' in window && Notification.permission === 'granted') {
          new Notification(item.title, { body: item.message });
        }
        loadAll().catch(() => undefined);
      } catch {
        // ignore
      }
    };
    return () => es.close();
  }, [loadAll]);

  const handleCheckNow = async () => {
    setChecking(true);
    try {
      const res = await api.checkReleasesNow();
      setWorkerHealth(res.worker);
      await loadAll();
      setToast(
        `Checked official TTD sources: ${res.newAnnouncements.length} new, ${res.changedAnnouncements.length} updated.`
      );
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Check failed');
    } finally {
      setChecking(false);
    }
  };

  const handleLaunchAssistant = async (params: {
    serviceId: string;
    serviceName: string;
    releaseId?: string;
    preferredDate?: string;
    officialUrl?: string;
  }) => {
    try {
      const res = await api.startGuidedBooking({
        ...params,
        launchBrowser: false,
      });
      setActiveSession(res.session);
      setAssistantOpen(true);
      await loadAll();
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Failed to launch assistant');
    }
  };

  const handleSaveProfile = async () => {
    try {
      await api.saveProfile({
        profileName,
        isDefault: true,
        consentGiven,
        preferredDarshanTypes: selectedDarshans,
        preferredSevas: selectedSevas,
        preferredMonths: ['February 2027', 'March 2027'],
        preferredDates: preferredDates.split(',').map((s) => s.trim()).filter(Boolean),
        preferredTimeSlots: [preferredTimeSlots],
        pilgrimCount,
        preferredReportingLocation: reportingLocation,
        accommodationPreference: accommodationPref,
      });
      await loadAll();
      setToast('Encrypted booking profile saved locally.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Could not save profile');
    }
  };

  const handleNotifAction = async (id: string, action: 'confirm' | 'remind_later' | 'skip', releaseId?: string) => {
    await api.actOnNotification(id, action);
    if (action === 'confirm' && releaseId) {
      const rel = releases.find((r) => r.id === releaseId);
      if (rel) {
        await handleLaunchAssistant({
          serviceId: rel.serviceId,
          serviceName: rel.serviceName,
          releaseId: rel.id,
          officialUrl: rel.officialBookingUrl,
        });
      }
    }
    await loadAll();
  };

  const nextReminder = notifications.find((n) => n.actionStatus === 'pending');

  return (
    <Box sx={{ display: 'flex', minHeight: '100vh', bgcolor: 'background.default' }}>
      {/* Navigation Drawer */}
      <Drawer
        variant="permanent"
        sx={{
          width: DRAWER_WIDTH,
          flexShrink: 0,
          '& .MuiDrawer-paper': {
            width: DRAWER_WIDTH,
            boxSizing: 'border-box',
            bgcolor: '#F7EFE8',
            borderRight: '1px solid #EAE0D6',
            p: 1.5,
          },
        }}
      >
        <Stack direction="row" alignItems="center" spacing={1.5} sx={{ px: 1.5, py: 2 }}>
          <Box
            sx={{
              width: 40,
              height: 40,
              borderRadius: 3,
              bgcolor: 'primary.main',
              color: 'white',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <TempleHindu />
          </Box>
          <Box>
            <Typography variant="subtitle1" fontWeight={700} lineHeight={1.2}>
              TTD Seva
            </Typography>
            <Typography variant="caption" color="text.secondary">
              Companion Agent
            </Typography>
          </Box>
        </Stack>

        <List sx={{ mt: 1 }}>
          {NAV_ITEMS.map((item, idx) => (
            <ListItemButton
              key={item.label}
              selected={activeTab === idx}
              onClick={() => setActiveTab(idx)}
              sx={{
                borderRadius: 999,
                mb: 0.5,
                '&.Mui-selected': {
                  bgcolor: 'primary.light',
                  color: 'primary.dark',
                  '& .MuiListItemIcon-root': { color: 'primary.dark' },
                },
              }}
            >
              <ListItemIcon sx={{ minWidth: 38 }}>{item.icon}</ListItemIcon>
              <ListItemText primary={item.label} primaryTypographyProps={{ fontSize: '0.9rem', fontWeight: 600 }} />
            </ListItemButton>
          ))}
        </List>

        <Box sx={{ mt: 'auto', p: 1.5, bgcolor: '#FFFFFF', borderRadius: 3, border: '1px solid #EAE0D6' }}>
          <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 0.5 }}>
            <Security fontSize="small" color="success" />
            <Typography variant="caption" fontWeight={700}>
              Local & Private
            </Typography>
          </Stack>
          <Typography variant="caption" color="text.secondary" display="block">
            Encrypted local SQLite. Zero TTD passwords, Aadhaar, or OTPs stored.
          </Typography>
        </Box>
      </Drawer>

      {/* Main Content */}
      <Box component="main" sx={{ flexGrow: 1, display: 'flex', flexDirection: 'column' }}>
        <AppBar
          position="sticky"
          elevation={0}
          sx={{ bgcolor: 'rgba(252, 248, 245, 0.9)', backdropFilter: 'blur(8px)', borderBottom: '1px solid #EFE7DF', color: 'text.primary' }}
        >
          <Toolbar sx={{ justifyContent: 'space-between' }}>
            <Box>
              <Typography variant="h6">{NAV_ITEMS[activeTab].label}</Typography>
              <Typography variant="caption" color="text.secondary">
                Monitor interval: {workerHealth?.intervalMinutes || 45} min • Timezone: Asia/Kolkata (IST)
              </Typography>
            </Box>
            <Stack direction="row" spacing={1.5} alignItems="center">
              <Button
                variant="outlined"
                startIcon={<Refresh />}
                onClick={handleCheckNow}
                disabled={checking}
              >
                {checking ? 'Checking TTD...' : 'Check Official Sources'}
              </Button>
              <Button
                variant="contained"
                startIcon={<Launch />}
                onClick={() =>
                  handleLaunchAssistant({
                    serviceId: 'sed-300',
                    serviceName: '₹300 Special Entry Darshan',
                  })
                }
              >
                Booking Assistant
              </Button>
            </Stack>
          </Toolbar>
        </AppBar>

        <Container maxWidth="xl" sx={{ py: 3 }}>
          <AgentBar onLaunchAssistant={handleLaunchAssistant} onNavigateTab={setActiveTab} />

          {/* TAB 0: DASHBOARD */}
          {activeTab === 0 && (
            <Grid container spacing={3}>
              <Grid size={{ xs: 12, md: 4 }}>
                <Card sx={{ height: '100%' }}>
                  <CardContent sx={{ p: 2.5 }}>
                    <Typography variant="overline" color="text.secondary">
                      Next Booking Reminder
                    </Typography>
                    {nextReminder ? (
                      <Box sx={{ mt: 1 }}>
                        <Typography variant="h6" gutterBottom>
                          {nextReminder.title}
                        </Typography>
                        <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'pre-line', mb: 2 }}>
                          {nextReminder.message}
                        </Typography>
                        <Stack direction="row" spacing={1}>
                          <Button
                            size="small"
                            variant="contained"
                            onClick={() => handleNotifAction(nextReminder.id, 'confirm', nextReminder.releaseId)}
                          >
                            Confirm
                          </Button>
                          <Button
                            size="small"
                            variant="outlined"
                            onClick={() => handleNotifAction(nextReminder.id, 'remind_later')}
                          >
                            Remind Later
                          </Button>
                          <Button size="small" onClick={() => handleNotifAction(nextReminder.id, 'skip')}>
                            Skip
                          </Button>
                        </Stack>
                      </Box>
                    ) : (
                      <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                        No pending reminders. Click "Remind Me" on any upcoming release below to schedule 1-day and 30-min alerts.
                      </Typography>
                    )}
                  </CardContent>
                </Card>
              </Grid>

              <Grid size={{ xs: 12, md: 4 }}>
                <Card sx={{ height: '100%' }}>
                  <CardContent sx={{ p: 2.5 }}>
                    <Typography variant="overline" color="text.secondary">
                      Today&apos;s Notifications
                    </Typography>
                    <Typography variant="h4" sx={{ my: 1 }}>
                      {notifications.length}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      {notifications.filter((n) => n.actionStatus === 'pending').length} pending your action •{' '}
                      {notifications.filter((n) => n.sentAt).length} delivered
                    </Typography>
                  </CardContent>
                </Card>
              </Grid>

              <Grid size={{ xs: 12, md: 4 }}>
                <Card sx={{ height: '100%' }}>
                  <CardContent sx={{ p: 2.5 }}>
                    <Typography variant="overline" color="text.secondary">
                      Booking Activity
                    </Typography>
                    <Typography variant="h4" sx={{ my: 1 }}>
                      {bookings.length}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      {bookings.filter((b) => b.status === 'confirmed').length} confirmed •{' '}
                      {bookings.filter((b) => b.status === 'awaiting_payment').length} awaiting payment verification
                    </Typography>
                  </CardContent>
                </Card>
              </Grid>

              <Grid size={{ xs: 12 }}>
                <Card>
                  <CardContent sx={{ p: 3 }}>
                    <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
                      <Typography variant="h6">Upcoming TTD Releases</Typography>
                      <Typography variant="caption" color="text.secondary">
                        Official announcements are marked Confirmed; historical pattern estimates are marked Tentative.
                      </Typography>
                    </Stack>

                    <Grid container spacing={2}>
                      {releases.map((r) => (
                        <Grid size={{ xs: 12, md: 6, lg: 4 }} key={r.id}>
                          <Card variant="outlined" sx={{ borderRadius: 3, height: '100%' }}>
                            <CardContent>
                              <Stack direction="row" justifyContent="space-between" alignItems="flex-start" sx={{ mb: 1 }}>
                                <Chip
                                  size="small"
                                  label={r.confirmationStatus === 'confirmed' ? 'Official Confirmed' : r.confirmationStatus === 'changed' ? 'Schedule Changed' : 'Tentative (Predicted)'}
                                  color={r.confirmationStatus === 'confirmed' ? 'success' : r.confirmationStatus === 'changed' ? 'error' : 'warning'}
                                />
                                <Chip size="small" label={r.language.toUpperCase()} variant="outlined" />
                              </Stack>

                              <Typography variant="subtitle1" fontWeight={700}>
                                {r.serviceName}
                              </Typography>
                              <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
                                Quota: <strong>{r.bookingMonth}</strong>
                              </Typography>

                              <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
                                <Schedule fontSize="small" color="primary" />
                                <Typography variant="body2" fontWeight={600}>
                                  {r.releaseDate} at {r.releaseTime} IST
                                </Typography>
                              </Stack>

                              <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 2 }}>
                                Source: {r.sourceName}
                              </Typography>

                              <Stack direction="row" spacing={1}>
                                <Button
                                  size="small"
                                  variant="outlined"
                                  onClick={async () => {
                                    await api.scheduleReminder(r.id);
                                    await loadAll();
                                    setToast(`Scheduled 1-day & 30-min reminders for ${r.serviceName}`);
                                  }}
                                >
                                  Remind Me
                                </Button>
                                <Button
                                  size="small"
                                  variant="contained"
                                  onClick={() =>
                                    handleLaunchAssistant({
                                      serviceId: r.serviceId,
                                      serviceName: r.serviceName,
                                      releaseId: r.id,
                                      officialUrl: r.officialBookingUrl,
                                    })
                                  }
                                >
                                  Prepare
                                </Button>
                              </Stack>
                            </CardContent>
                          </Card>
                        </Grid>
                      ))}
                    </Grid>
                  </CardContent>
                </Card>
              </Grid>
            </Grid>
          )}

          {/* TAB 1: RELEASE CALENDAR */}
          {activeTab === 1 && (
            <ReleaseCalendarView
              releases={releases}
              onSelectRelease={(rel) =>
                handleLaunchAssistant({
                  serviceId: rel.serviceId,
                  serviceName: rel.serviceName,
                  releaseId: rel.id,
                  officialUrl: rel.officialBookingUrl,
                })
              }
            />
          )}

          {/* TAB 2: MY PREFERENCES */}
          {activeTab === 2 && (
            <Grid container spacing={3}>
              <Grid size={{ xs: 12, md: 7 }}>
                <Card>
                  <CardContent sx={{ p: 3 }}>
                    <Typography variant="h6" gutterBottom>
                      Create / Update Encrypted Booking Profile
                    </Typography>
                    <Alert severity="info" sx={{ mb: 2, borderRadius: 3 }}>
                      Stored with AES-256-GCM local encryption. Never enter Aadhaar numbers, passwords, OTPs, or card details.
                    </Alert>

                    <Stack spacing={2}>
                      <TextField
                        label="Profile Name"
                        size="small"
                        value={profileName}
                        onChange={(e) => setProfileName(e.target.value)}
                      />
                      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                        <TextField
                          label="Number of Pilgrims"
                          type="number"
                          size="small"
                          value={pilgrimCount}
                          onChange={(e) => setPilgrimCount(Number(e.target.value))}
                          inputProps={{ min: 1, max: 10 }}
                          sx={{ width: 180 }}
                        />
                        <TextField
                          label="Preferred Dates (comma separated)"
                          size="small"
                          fullWidth
                          value={preferredDates}
                          onChange={(e) => setPreferredDates(e.target.value)}
                        />
                      </Stack>
                      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                        <TextField
                          label="Preferred Time Slot"
                          size="small"
                          fullWidth
                          value={preferredTimeSlots}
                          onChange={(e) => setPreferredTimeSlots(e.target.value)}
                        />
                        <TextField
                          label="Preferred Reporting Location"
                          size="small"
                          fullWidth
                          value={reportingLocation}
                          onChange={(e) => setReportingLocation(e.target.value)}
                        />
                      </Stack>
                      <TextField
                        label="Accommodation Preference"
                        size="small"
                        value={accommodationPref}
                        onChange={(e) => setAccommodationPref(e.target.value)}
                      />

                      <Box>
                        <Typography variant="subtitle2" gutterBottom>
                          Preferred Darshan Types
                        </Typography>
                        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                          {[
                            '₹300 Special Entry Darshan',
                            'Slotted Sarva Darshan (SSD)',
                            'SRIVANI Trust Darshan',
                            'Senior Citizen Darshan',
                            'Anga Pradakshina',
                          ].map((d) => {
                            const active = selectedDarshans.includes(d);
                            return (
                              <Chip
                                key={d}
                                label={d}
                                color={active ? 'primary' : 'default'}
                                variant={active ? 'filled' : 'outlined'}
                                onClick={() =>
                                  setSelectedDarshans((prev) =>
                                    active ? prev.filter((x) => x !== d) : [...prev, d]
                                  )
                                }
                              />
                            );
                          })}
                        </Stack>
                      </Box>

                      <Box>
                        <Typography variant="subtitle2" gutterBottom>
                          Preferred Sevas
                        </Typography>
                        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                          {['Suprabhatam', 'Thomala Seva', 'Archana', 'Kalyanotsavam', 'Srivari Seva'].map((s) => {
                            const active = selectedSevas.includes(s);
                            return (
                              <Chip
                                key={s}
                                label={s}
                                color={active ? 'secondary' : 'default'}
                                variant={active ? 'filled' : 'outlined'}
                                onClick={() =>
                                  setSelectedSevas((prev) =>
                                    active ? prev.filter((x) => x !== s) : [...prev, s]
                                  )
                                }
                              />
                            );
                          })}
                        </Stack>
                      </Box>

                      <FormControlLabel
                        control={
                          <Checkbox checked={consentGiven} onChange={(e) => setConsentGiven(e.target.checked)} />
                        }
                        label="I give explicit consent to store these non-credential booking preferences locally with AES-256-GCM encryption."
                      />

                      <Button variant="contained" startIcon={<Add />} onClick={handleSaveProfile}>
                        Save Booking Profile
                      </Button>
                    </Stack>
                  </CardContent>
                </Card>
              </Grid>

              <Grid size={{ xs: 12, md: 5 }}>
                <Card>
                  <CardContent sx={{ p: 3 }}>
                    <Typography variant="h6" gutterBottom>
                      Saved Profiles ({profiles.length})
                    </Typography>
                    <Stack spacing={2}>
                      {profiles.map((p) => (
                        <Card key={p.id} variant="outlined" sx={{ p: 2, borderRadius: 3 }}>
                          <Stack direction="row" justifyContent="space-between" alignItems="center">
                            <Typography fontWeight={700}>{p.profileName}</Typography>
                            {p.isDefault && <Chip label="Default" size="small" color="primary" />}
                          </Stack>
                          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                            Pilgrims: {p.pilgrimCount} • Dates: {p.preferredDates.join(', ') || 'Flexible'}
                          </Typography>
                          <Typography variant="caption" color="text.secondary" display="block">
                            Darshan: {p.preferredDarshanTypes.join(', ') || 'Any'}
                          </Typography>
                        </Card>
                      ))}
                      {profiles.length === 0 && (
                        <Typography variant="body2" color="text.secondary">
                          No profiles saved yet. Create your default profile on the left so reminders and the booking
                          assistant remember your preferences.
                        </Typography>
                      )}
                    </Stack>
                  </CardContent>
                </Card>
              </Grid>
            </Grid>
          )}

          {/* TAB 3: BOOKING HISTORY */}
          {activeTab === 3 && (
            <Card>
              <CardContent sx={{ p: 3 }}>
                <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
                  <Typography variant="h6">Booking & Payment History</Typography>
                  <Tabs value={historyFilter} onChange={(_, v) => setHistoryFilter(v)}>
                    <Tab label="All" value="all" />
                    <Tab label="Confirmed" value="confirmed" />
                    <Tab label="Pending Payment" value="awaiting_payment" />
                    <Tab label="Failed" value="failed" />
                  </Tabs>
                </Stack>

                <Stack spacing={2}>
                  {bookings
                    .filter((b) => historyFilter === 'all' || b.status === historyFilter)
                    .map((b) => (
                      <Card key={b.id} variant="outlined" sx={{ p: 2, borderRadius: 3 }}>
                        <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" spacing={2}>
                          <Box>
                            <Stack direction="row" spacing={1} alignItems="center">
                              <Typography fontWeight={700}>{b.serviceName}</Typography>
                              <Chip
                                size="small"
                                label={b.status}
                                color={b.status === 'confirmed' ? 'success' : b.status === 'failed' ? 'error' : 'warning'}
                              />
                              <Chip size="small" variant="outlined" label={`Payment: ${b.paymentStatus}`} />
                            </Stack>
                            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                              Date: {b.darshanOrSevaDate} • Pilgrims: {b.pilgrimCount} • Location: {b.reportingLocation || 'TBD'}
                            </Typography>
                            {b.bookingReference && (
                              <Typography variant="caption" fontWeight={600} color="primary">
                                Reference: {b.bookingReference}
                              </Typography>
                            )}
                          </Box>

                          <Stack direction="row" spacing={1} alignItems="center">
                            {b.status !== 'confirmed' && (
                              <Button
                                size="small"
                                variant="outlined"
                                color="success"
                                startIcon={<CheckCircle />}
                                onClick={async () => {
                                  await api.updateBooking(b.id, { status: 'confirmed', paymentStatus: 'paid' });
                                  await loadAll();
                                  setToast('Booking marked confirmed.');
                                }}
                              >
                                Verify Paid
                              </Button>
                            )}
                          </Stack>
                        </Stack>
                      </Card>
                    ))}
                  {bookings.length === 0 && (
                    <Typography variant="body2" color="text.secondary">
                      No booking records yet. Start a guided session to track your bookings here.
                    </Typography>
                  )}
                </Stack>
              </CardContent>
            </Card>
          )}

          {/* TAB 4: NOTIFICATION SETTINGS */}
          {activeTab === 4 && notifSettings && (
            <Card>
              <CardContent sx={{ p: 3 }}>
                <Typography variant="h6" gutterBottom>
                  Proactive Notification Preferences
                </Typography>
                <Stack spacing={1.5} sx={{ maxWidth: 520 }}>
                  <FormControlLabel
                    control={
                      <Switch
                        checked={notifSettings.oneDayReminder}
                        onChange={async (e) =>
                          setNotifSettings(await api.updateNotificationSettings({ oneDayReminder: e.target.checked }))
                        }
                      />
                    }
                    label="One-day-before release reminders"
                  />
                  <FormControlLabel
                    control={
                      <Switch
                        checked={notifSettings.thirtyMinReminder}
                        onChange={async (e) =>
                          setNotifSettings(await api.updateNotificationSettings({ thirtyMinReminder: e.target.checked }))
                        }
                      />
                    }
                    label="30-minute-before release reminders"
                  />
                  <FormControlLabel
                    control={
                      <Switch
                        checked={notifSettings.releaseLiveAlert}
                        onChange={async (e) =>
                          setNotifSettings(await api.updateNotificationSettings({ releaseLiveAlert: e.target.checked }))
                        }
                      />
                    }
                    label="Release-live & official press announcement alerts"
                  />
                  <Divider />
                  <FormControlLabel
                    control={
                      <Switch
                        checked={notifSettings.desktopEnabled}
                        onChange={async (e) =>
                          setNotifSettings(await api.updateNotificationSettings({ desktopEnabled: e.target.checked }))
                        }
                      />
                    }
                    label="Desktop notifications (real-time SSE + Web Notification)"
                  />
                  <FormControlLabel
                    control={
                      <Switch
                        checked={notifSettings.emailEnabled}
                        onChange={async (e) =>
                          setNotifSettings(await api.updateNotificationSettings({ emailEnabled: e.target.checked }))
                        }
                      />
                    }
                    label="Email notifications (requires SMTP config in .env)"
                  />
                  <FormControlLabel
                    control={
                      <Switch
                        checked={notifSettings.telegramEnabled}
                        onChange={async (e) =>
                          setNotifSettings(await api.updateNotificationSettings({ telegramEnabled: e.target.checked }))
                        }
                      />
                    }
                    label="Telegram bot notifications (optional)"
                  />
                  <Box sx={{ pt: 1 }}>
                    <Button
                      variant="outlined"
                      onClick={() => {
                        if ('Notification' in window) {
                          Notification.requestPermission().then((p) =>
                            setToast(`Browser notification permission: ${p}`)
                          );
                        }
                      }}
                    >
                      Enable Browser Desktop Permission
                    </Button>
                  </Box>
                </Stack>
              </CardContent>
            </Card>
          )}

          {/* TAB 5: SOURCE VERIFICATION & SERVICE CATALOGUE */}
          {activeTab === 5 && (
            <Grid container spacing={3}>
              <Grid size={{ xs: 12 }}>
                <Card>
                  <CardContent sx={{ p: 3 }}>
                    <Typography variant="h6" gutterBottom>
                      Official TTD Source Verification
                    </Typography>
                    <Grid container spacing={2}>
                      {sources.map((s) => (
                        <Grid size={{ xs: 12, md: 4 }} key={s.sourceUrl}>
                          <Card variant="outlined" sx={{ p: 2, borderRadius: 3 }}>
                            <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
                              <Typography fontWeight={700}>{s.sourceName}</Typography>
                              <Chip
                                size="small"
                                label={s.status}
                                color={s.status === 'healthy' ? 'success' : 'warning'}
                              />
                            </Stack>
                            <Typography variant="caption" color="text.secondary" display="block">
                              URL: {s.sourceUrl}
                            </Typography>
                            <Typography variant="caption" color="text.secondary" display="block">
                              Last Checked: {new Date(s.lastCheckedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST
                            </Typography>
                            <Typography variant="caption" color="text.secondary" display="block">
                              Items Parsed: {s.itemsFound}
                            </Typography>
                          </Card>
                        </Grid>
                      ))}
                    </Grid>
                  </CardContent>
                </Card>
              </Grid>

              <Grid size={{ xs: 12 }}>
                <Card>
                  <CardContent sx={{ p: 3 }}>
                    <Typography variant="h6" gutterBottom>
                      Configurable TTD Service Catalogue ({services.length} Services)
                    </Typography>
                    <Grid container spacing={1.5}>
                      {services.map((svc) => (
                        <Grid size={{ xs: 12, md: 6 }} key={svc.id}>
                          <Card variant="outlined" sx={{ p: 1.5, borderRadius: 3 }}>
                            <Stack direction="row" justifyContent="space-between" alignItems="center">
                              <Box>
                                <Typography variant="subtitle2" fontWeight={700}>
                                  {svc.name}
                                </Typography>
                                <Typography variant="caption" color="text.secondary" display="block">
                                  {svc.typicalReleasePattern}
                                </Typography>
                              </Box>
                              <Switch
                                checked={svc.enabled}
                                onChange={async (e) => {
                                  await api.toggleService(svc.id, e.target.checked);
                                  await loadAll();
                                }}
                              />
                            </Stack>
                          </Card>
                        </Grid>
                      ))}
                    </Grid>
                  </CardContent>
                </Card>
              </Grid>
            </Grid>
          )}
        </Container>
      </Box>

      <BookingAssistantDialog
        open={assistantOpen}
        session={activeSession}
        onClose={() => setAssistantOpen(false)}
        onSessionUpdated={setActiveSession}
        onBookingConfirmed={loadAll}
      />

      <Snackbar
        open={Boolean(toast)}
        autoHideDuration={4500}
        onClose={() => setToast(null)}
        message={toast}
      />
    </Box>
  );
}
