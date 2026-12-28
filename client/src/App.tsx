import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AutoAwesome,
  CalendarMonth,
  ChevronLeft,
  ChevronRight,
  DarkMode,
  Dashboard as DashboardIcon,
  DirectionsBus,
  EventAvailable,
  History,
  Launch,
  LightMode,
  Menu as MenuIcon,
  MenuBook,
  NotificationsActive,
  Person,
  Refresh,
  Schedule,
  Security,
  TempleHindu,
  Add,
  CheckCircle,
} from '@mui/icons-material';
import {
  Alert,
  AppBar,
  BottomNavigation,
  BottomNavigationAction,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  Chip,
  Container,
  CssBaseline,
  Divider,
  Drawer,
  FormControlLabel,
  Grid2 as Grid,
  IconButton,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Paper,
  Snackbar,
  Stack,
  Switch,
  Tab,
  Tabs,
  TextField,
  ThemeProvider,
  Toolbar,
  Typography,
  useMediaQuery,
} from '@mui/material';
import { onAuthStateChanged, User } from 'firebase/auth';
import { AgentBar } from './components/AgentBar';
import { AgentCommandCentreView } from './components/AgentCommandCentreView';
import { AgenticBookingView } from './components/AgenticBookingView';
import { BookingAssistantDialog } from './components/BookingAssistantDialog';
import { BookingPreparationView } from './components/BookingPreparationView';
import { KnowledgeCentreView } from './components/KnowledgeCentreView';
import { PilgrimagePlannerView } from './components/PilgrimagePlannerView';
import { ReleaseCalendarView } from './components/ReleaseCalendarView';
import { TTDAccountsView, TTDAccountItem } from './components/TTDAccountsView';
import { auth, signInWithGoogle, signOutUser } from './firebase';
import { api, KnowledgeArticle } from './services/api';
import {
  saveBookingToFirestore,
  saveProfileToFirestore,
  subscribeUserBookings,
  subscribeUserProfiles,
} from './services/firestoreSync';
import { createM3Theme } from './theme/m3Theme';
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

const NAV_ITEMS = [
  { label: 'Dashboard', shortLabel: 'Home', icon: <DashboardIcon /> },
  { label: 'AI Assistant', shortLabel: 'AI', icon: <AutoAwesome /> },
  { label: 'Release Calendar', shortLabel: 'Calendar', icon: <CalendarMonth /> },
  { label: 'Booking Preparation', shortLabel: 'Prepare', icon: <EventAvailable /> },
  { label: 'Booking History', shortLabel: 'History', icon: <History /> },
  { label: 'Devotee Profiles', shortLabel: 'Profiles', icon: <Person /> },
  { label: 'Notification Settings', shortLabel: 'Alerts', icon: <NotificationsActive /> },
  { label: 'Knowledge Centre', shortLabel: 'Guide', icon: <MenuBook /> },
  { label: 'Pilgrimage Planner', shortLabel: 'Planner', icon: <DirectionsBus /> },
];

export default function App() {
  const [mode, setMode] = useState<'light' | 'dark'>('light');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [activeTab, setActiveTab] = useState(0);

  const theme = useMemo(() => createM3Theme(mode), [mode]);
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));

  const [releases, setReleases] = useState<ReleaseAnnouncement[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [profiles, setProfiles] = useState<BookingProfile[]>([]);
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [sources, setSources] = useState<SourceCheckStatus[]>([]);
  const [services, setServices] = useState<TTDServiceItem[]>([]);
  const [knowledge, setKnowledge] = useState<KnowledgeArticle[]>([]);
  const [ttdAccounts, setTtdAccounts] = useState<TTDAccountItem[]>([]);
  const [notifSettings, setNotifSettings] = useState<NotificationSettings | null>(null);
  const [workerHealth, setWorkerHealth] = useState<WorkerHealth | null>(null);

  const [checking, setChecking] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authPopupFallback, setAuthPopupFallback] = useState(false);

  const [assistantOpen, setAssistantOpen] = useState(false);
  const [activeSession, setActiveSession] = useState<GuidedBookingSession | null>(null);

  // Devotee Profile Form
  const [profileName, setProfileName] = useState('Family Pilgrimage Profile');
  const [pilgrimCount, setPilgrimCount] = useState(2);
  const [preferredDates, setPreferredDates] = useState('2027-02-15');
  const [preferredTimeSlots, setPreferredTimeSlots] = useState('10:00 AM - 12:00 PM IST');
  const [reportingLocation, setReportingLocation] = useState('Tirumala / ATC');
  const [accommodationPref, setAccommodationPref] = useState('Tirumala Cottage (₹1000)');
  const [selectedDarshans, setSelectedDarshans] = useState<string[]>(['₹300 Special Entry Darshan']);
  const [selectedSevas, setSelectedSevas] = useState<string[]>(['Suprabhatam', 'Kalyanotsavam']);
  const [consentGiven, setConsentGiven] = useState(true);
  const [historyFilter, setHistoryFilter] = useState('all');

  const loadAll = useCallback(async () => {
    const [rel, notifs, profs, bks, srcs, svcs, kb, accs, nSet, health] = await Promise.all([
      api.getReleases(),
      api.getNotifications(),
      api.getProfiles().catch(() => []),
      api.getBookings(),
      api.getSources(),
      api.getServices(),
      api.getKnowledge(),
      api.getTTDAccounts().catch(() => []),
      api.getNotificationSettings(),
      api.getHealth(),
    ]);
    setReleases(rel);
    setNotifications(notifs);
    if (!auth.currentUser) {
      setProfiles(profs);
      setBookings(bks);
    }
    setSources(srcs);
    setServices(svcs);
    setKnowledge(kb);
    setTtdAccounts(accs);
    setNotifSettings(nSet);
    setWorkerHealth(health.worker);
  }, []);

  useEffect(() => {
    let unsubProfiles: (() => void) | null = null;
    let unsubBookings: (() => void) | null = null;
    let es: EventSource | null = null;

    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      setAuthUser(user);
      setAuthPopupFallback(false);
      unsubProfiles?.();
      unsubBookings?.();
      es?.close();
      unsubProfiles = null;
      unsubBookings = null;
      es = null;

      if (user) {
        unsubProfiles = subscribeUserProfiles(user.uid, (list) => setProfiles(list));
        unsubBookings = subscribeUserBookings(user.uid, (list) => setBookings(list));
        loadAll().catch(() => undefined);

        const token = await user.getIdToken().catch(() => '');
        if (token) {
          es = new EventSource(`/api/notifications/stream?token=${encodeURIComponent(token)}`);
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
        }
      } else {
        api.getKnowledge().then(setKnowledge).catch(() => undefined);
      }
    });

    return () => {
      es?.close();
      unsubAuth();
      unsubProfiles?.();
      unsubBookings?.();
    };
  }, [loadAll]);

  const handleGoogleSignIn = async (): Promise<User | null> => {
    try {
      const user = await signInWithGoogle();
      setAuthPopupFallback(false);
      return user;
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request' ||
        code === 'auth/unauthorized-domain' ||
        (typeof window !== 'undefined' && window.self !== window.top)
      ) {
        setAuthPopupFallback(true);
      }
      setToast(err instanceof Error ? err.message : 'Google Sign-In failed');
      return null;
    }
  };

  const handleCheckNow = async () => {
    setChecking(true);
    try {
      const res = await api.checkReleasesNow();
      setWorkerHealth(res.worker);
      await loadAll();
      setToast(`Checked TTD portals: ${res.newAnnouncements.length} new, ${res.changedAnnouncements.length} updated.`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Check failed');
    } finally {
      setChecking(false);
    }
  };

  const handleLaunchAssistant = async (params: {
    ttdAccountId?: string;
    serviceId: string;
    serviceName: string;
    releaseId?: string;
    preferredDate?: string;
    pilgrimCount?: number;
    officialUrl?: string;
  }) => {
    try {
      const res = await api.startGuidedBooking({ ...params, launchBrowser: false });
      if (auth.currentUser) {
        await saveBookingToFirestore(res.booking);
      }
      setActiveSession(res.session);
      setAssistantOpen(true);
      await loadAll();
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Failed to launch assistant');
    }
  };

  const handleSaveProfile = async () => {
    try {
      let user = auth.currentUser;
      if (!user) {
        user = await handleGoogleSignIn();
        if (!user) return;
      }
      const profileData = {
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
      };
      await saveProfileToFirestore(profileData);
      await api.saveProfile(profileData);
      await loadAll();
      setToast('Devotee profile saved securely.');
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
  const drawerWidth = sidebarOpen ? 248 : 76;

  const sidebarContent = (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', p: 1.5 }}>
      <Stack direction="row" alignItems="center" justifyContent={sidebarOpen ? 'space-between' : 'center'} sx={{ px: 1, py: 1.5 }}>
        <Stack direction="row" alignItems="center" spacing={1.2}>
          <Box
            sx={{
              width: 38,
              height: 38,
              borderRadius: 2.5,
              bgcolor: 'primary.main',
              color: 'primary.contrastText',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <TempleHindu fontSize="small" />
          </Box>
          {sidebarOpen && (
            <Box>
              <Typography variant="subtitle1" fontWeight={700} lineHeight={1.15}>
                TTD Seva
              </Typography>
              <Typography variant="caption" color="text.secondary">
                Devotee Companion
              </Typography>
            </Box>
          )}
        </Stack>
        {!isMobile && (
          <IconButton size="small" onClick={() => setSidebarOpen((s) => !s)} aria-label="Toggle sidebar">
            {sidebarOpen ? <ChevronLeft /> : <ChevronRight />}
          </IconButton>
        )}
      </Stack>

      <List sx={{ mt: 1, flexGrow: 1 }}>
        {NAV_ITEMS.map((item, idx) => (
          <ListItemButton
            key={item.label}
            selected={activeTab === idx}
            onClick={() => {
              setActiveTab(idx);
              setMobileDrawerOpen(false);
            }}
            sx={{
              borderRadius: 999,
              mb: 0.5,
              justifyContent: sidebarOpen ? 'flex-start' : 'center',
              px: sidebarOpen ? 2 : 1.2,
              '&.Mui-selected': {
                bgcolor: 'primary.light',
                color: 'primary.dark',
                '& .MuiListItemIcon-root': { color: 'primary.dark' },
              },
            }}
          >
            <ListItemIcon sx={{ minWidth: sidebarOpen ? 36 : 'auto' }}>{item.icon}</ListItemIcon>
            {sidebarOpen && (
              <ListItemText primary={item.label} primaryTypographyProps={{ fontSize: '0.88rem', fontWeight: 600 }} />
            )}
          </ListItemButton>
        ))}
      </List>

      {sidebarOpen && (
        <Box sx={{ p: 1.5, borderRadius: 3, border: '1px solid', borderColor: 'divider' }}>
          <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 0.5 }}>
            <Security fontSize="small" color="success" />
            <Typography variant="caption" fontWeight={700}>
              Privacy First
            </Typography>
          </Stack>
          <Typography variant="caption" color="text.secondary" display="block">
            Zero Aadhaar, TTD passwords, OTPs, or payment cards stored.
          </Typography>
        </Box>
      )}
    </Box>
  );

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <Box sx={{ display: 'flex', minHeight: '100vh', bgcolor: 'background.default', pb: isMobile ? 8 : 0 }}>
        {/* Desktop Collapsible Sidebar */}
        {!isMobile && (
          <Drawer
            variant="permanent"
            sx={{
              width: drawerWidth,
              flexShrink: 0,
              transition: 'width 0.2s ease',
              '& .MuiDrawer-paper': {
                width: drawerWidth,
                boxSizing: 'border-box',
                bgcolor: mode === 'light' ? '#F5EDE4' : '#1D1718',
                borderRight: '1px solid',
                borderColor: 'divider',
                overflowX: 'hidden',
              },
            }}
          >
            {sidebarContent}
          </Drawer>
        )}

        {/* Mobile Drawer for all 9 sections */}
        {isMobile && (
          <Drawer open={mobileDrawerOpen} onClose={() => setMobileDrawerOpen(false)}>
            <Box sx={{ width: 260, height: '100%' }}>{sidebarContent}</Box>
          </Drawer>
        )}

        <Box component="main" sx={{ flexGrow: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
          <AppBar
            position="sticky"
            elevation={0}
            sx={{
              bgcolor: mode === 'light' ? 'rgba(252, 248, 242, 0.92)' : 'rgba(22, 18, 19, 0.92)',
              backdropFilter: 'blur(8px)',
              borderBottom: '1px solid',
              borderColor: 'divider',
              color: 'text.primary',
            }}
          >
            <Toolbar sx={{ justifyContent: 'space-between', gap: 1 }}>
              <Stack direction="row" spacing={1} alignItems="center">
                {isMobile && (
                  <IconButton onClick={() => setMobileDrawerOpen(true)} aria-label="Open menu">
                    <MenuIcon />
                  </IconButton>
                )}
                <Box>
                  <Typography variant="h6" noWrap>
                    {NAV_ITEMS[activeTab].label}
                  </Typography>
                  <Typography variant="caption" color="text.secondary" noWrap display={{ xs: 'none', sm: 'block' }}>
                    IST (Asia/Kolkata) • Interval: {workerHealth?.intervalMinutes || 45} min
                  </Typography>
                </Box>
              </Stack>

              <Stack direction="row" spacing={1} alignItems="center">
                <IconButton
                  onClick={() => setMode((m) => (m === 'light' ? 'dark' : 'light'))}
                  aria-label="Toggle dark mode"
                >
                  {mode === 'light' ? <DarkMode fontSize="small" /> : <LightMode fontSize="small" />}
                </IconButton>

                {authUser ? (
                  <Chip
                    size="small"
                    label={authUser.email?.split('@')[0] || 'Account'}
                    onDelete={signOutUser}
                    color="secondary"
                    variant="outlined"
                  />
                ) : (
                  <Button size="small" variant="outlined" color="secondary" onClick={handleGoogleSignIn}>
                    Sign in
                  </Button>
                )}

                {!isMobile && (
                  <Button size="small" variant="outlined" startIcon={<Refresh />} onClick={handleCheckNow} disabled={checking}>
                    {checking ? 'Checking...' : 'Check TTD'}
                  </Button>
                )}
                <Button
                  size="small"
                  variant="contained"
                  startIcon={<Launch />}
                  onClick={() => setActiveTab(3)}
                >
                  Prepare
                </Button>
              </Stack>
            </Toolbar>
          </AppBar>

          <Container maxWidth="xl" sx={{ py: 3 }}>
            {authPopupFallback && (
              <Alert
                severity="warning"
                sx={{ mb: 2, borderRadius: 3 }}
                action={
                  <Button
                    color="inherit"
                    size="small"
                    href={typeof window !== 'undefined' ? window.location.href : '#'}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Open in Browser to Sign In
                  </Button>
                }
              >
                Sign-in popup was blocked in embedded preview. Open in a full browser tab to sign in with Google.
              </Alert>
            )}

            {/* Always-accessible AI Assistant bar on Dashboard & AI Assistant views */}
            {(activeTab === 0 || activeTab === 1) && (
              <AgentBar onLaunchAssistant={handleLaunchAssistant} onNavigateTab={setActiveTab} />
            )}

            {/* 0: DASHBOARD (Focused & Minimal) */}
            {activeTab === 0 && (
              <Grid container spacing={3}>
                {nextReminder && (
                  <Grid size={{ xs: 12 }}>
                    <Card sx={{ borderColor: 'secondary.main' }}>
                      <CardContent sx={{ p: 2.5 }}>
                        <Typography variant="overline" color="secondary.main">
                          Next Booking Reminder
                        </Typography>
                        <Typography variant="h6" gutterBottom>
                          {nextReminder.title}
                        </Typography>
                        <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'pre-line', mb: 2 }}>
                          {nextReminder.message}
                        </Typography>
                        <Stack direction="row" spacing={1}>
                          <Button size="small" variant="contained" onClick={() => handleNotifAction(nextReminder.id, 'confirm', nextReminder.releaseId)}>
                            Confirm
                          </Button>
                          <Button size="small" variant="outlined" onClick={() => handleNotifAction(nextReminder.id, 'remind_later')}>
                            Remind Later
                          </Button>
                          <Button size="small" onClick={() => handleNotifAction(nextReminder.id, 'skip')}>
                            Skip
                          </Button>
                        </Stack>
                      </CardContent>
                    </Card>
                  </Grid>
                )}

                <Grid size={{ xs: 12 }}>
                  <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
                    <Typography variant="h6">Upcoming TTD Releases</Typography>
                    <Button size="small" onClick={handleCheckNow} disabled={checking}>
                      {checking ? 'Refreshing...' : 'Refresh Sources'}
                    </Button>
                  </Stack>
                  <Grid container spacing={2}>
                    {releases.slice(0, 6).map((r) => (
                      <Grid size={{ xs: 12, md: 6, lg: 4 }} key={r.id}>
                        <Card sx={{ height: '100%' }}>
                          <CardContent>
                            <Stack direction="row" justifyContent="space-between" sx={{ mb: 1 }}>
                              <Chip
                                size="small"
                                label={
                                  r.confirmationStatus === 'confirmed'
                                    ? 'Official Confirmed'
                                    : r.confirmationStatus === 'needs_verification'
                                      ? 'Needs Verification'
                                      : r.confirmationStatus === 'changed'
                                        ? 'Schedule Changed'
                                        : 'Tentative Estimate'
                                }
                                color={
                                  r.confirmationStatus === 'confirmed'
                                    ? 'success'
                                    : r.confirmationStatus === 'changed'
                                      ? 'error'
                                      : 'warning'
                                }
                              />
                              <Chip size="small" label={r.language.toUpperCase()} variant="outlined" />
                            </Stack>
                            <Typography variant="subtitle1" fontWeight={700}>
                              {r.serviceName}
                            </Typography>
                            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                              Quota: <strong>{r.bookingMonth}</strong>
                            </Typography>
                            <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
                              <Schedule fontSize="small" color="primary" />
                              <Typography variant="body2" fontWeight={600}>
                                {r.releaseDate ? `${r.releaseDate} at ${r.releaseTime || 'TBD'} IST` : 'Date pending verification'}
                              </Typography>
                            </Stack>
                            <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 2 }}>
                              {r.sourceName}
                            </Typography>
                            <Stack direction="row" spacing={1}>
                              <Button
                                size="small"
                                variant="outlined"
                                disabled={!r.releaseTimestampIst}
                                onClick={async () => {
                                  await api.scheduleReminder(r.id);
                                  await loadAll();
                                  setToast(`Scheduled reminders for ${r.serviceName}`);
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
                </Grid>
              </Grid>
            )}

            {/* 1: AI ASSISTANT & AGENT COMMAND CENTRE */}
            {activeTab === 1 && (
              <Stack spacing={3}>
                <AgentCommandCentreView accounts={ttdAccounts} onRefreshAll={loadAll} />
                <Card>
                  <CardContent sx={{ p: 3 }}>
                    <Typography variant="h6" gutterBottom>
                      Multilingual TTD Assistant Capabilities
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      Ask in English, Telugu, or Tamil about upcoming Darshan & Seva releases, e-DIP schedules, dress code,
                      accommodation, or Tirumala travel planning. Answers include official source citations and never
                      invent unconfirmed release dates.
                    </Typography>
                  </CardContent>
                </Card>
              </Stack>
            )}

            {/* 2: RELEASE CALENDAR */}
            {activeTab === 2 && (
              <ReleaseCalendarView
                releases={releases.filter((r) => Boolean(r.releaseDate)) as Array<ReleaseAnnouncement & { releaseDate: string; releaseTime: string }>}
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

            {/* 3: BOOKING PREPARATION */}
            {activeTab === 3 && (
              <>
                <BookingPreparationView
                  services={services}
                  accounts={ttdAccounts}
                  defaultProfile={profiles[0] || null}
                  onStartGuidedBooking={handleLaunchAssistant}
                />
                <AgenticBookingView
                  services={services}
                  accounts={ttdAccounts}
                  onRefreshBookings={loadAll}
                />
              </>
            )}

            {/* 4: BOOKING HISTORY */}
            {activeTab === 4 && (
              <Card>
                <CardContent sx={{ p: 3 }}>
                  <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={{ sm: 'center' }} sx={{ mb: 2 }}>
                    <Typography variant="h6">Booking History</Typography>
                    <Tabs value={historyFilter} onChange={(_, v) => setHistoryFilter(v)} variant="scrollable">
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
                        <Card key={b.id} variant="outlined" sx={{ p: 2 }}>
                          <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" spacing={2}>
                            <Box>
                              <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                                <Typography fontWeight={700}>{b.serviceName}</Typography>
                                <Chip size="small" label={b.status} color={b.status === 'confirmed' ? 'success' : b.status === 'failed' ? 'error' : 'warning'} />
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
                            {b.status !== 'confirmed' && (
                              <Button
                                size="small"
                                variant="outlined"
                                color="success"
                                startIcon={<CheckCircle />}
                                onClick={async () => {
                                  const updated = await api.updateBooking(b.id, { status: 'confirmed', paymentStatus: 'paid' });
                                  if (auth.currentUser) await saveBookingToFirestore(updated);
                                  await loadAll();
                                  setToast('Booking marked confirmed.');
                                }}
                              >
                                Verify Paid
                              </Button>
                            )}
                          </Stack>
                        </Card>
                      ))}
                    {bookings.length === 0 && (
                      <Typography variant="body2" color="text.secondary">
                        No booking records yet. Use Booking Preparation to start a guided booking.
                      </Typography>
                    )}
                  </Stack>
                </CardContent>
              </Card>
            )}

            {/* 5: DEVOTEE PROFILES & MY TTD ACCOUNTS */}
            {activeTab === 5 && (
              <Stack spacing={3}>
                <TTDAccountsView
                  accounts={ttdAccounts}
                  onSaveAccount={async (payload) => {
                    await api.saveTTDAccount(payload);
                    await loadAll();
                    setToast('Personal TTD account saved.');
                  }}
                  onDeleteAccount={async (id) => {
                    await api.deleteTTDAccount(id);
                    await loadAll();
                    setToast('TTD account removed.');
                  }}
                  onPrepareForAccount={(acc) => {
                    handleLaunchAssistant({
                      serviceId: 'sed-300',
                      serviceName: `₹300 Special Entry Darshan (${acc.friendlyName})`,
                      pilgrimCount: acc.pilgrimCount,
                    });
                  }}
                />
                <Grid container spacing={3}>
                <Grid size={{ xs: 12, md: 7 }}>
                  <Card>
                    <CardContent sx={{ p: 3 }}>
                      <Typography variant="h6" gutterBottom>
                        Devotee Booking Profile
                      </Typography>
                      <Alert severity="info" sx={{ mb: 2, borderRadius: 3 }}>
                        Only permitted preferences are stored. Never enter Aadhaar numbers, passwords, OTPs, or payment cards.
                      </Alert>
                      <Stack spacing={2}>
                        <TextField label="Profile Name" size="small" value={profileName} onChange={(e) => setProfileName(e.target.value)} />
                        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                          <TextField
                            label="Pilgrims"
                            type="number"
                            size="small"
                            value={pilgrimCount}
                            onChange={(e) => setPilgrimCount(Number(e.target.value))}
                            inputProps={{ min: 1, max: 10 }}
                            sx={{ width: { xs: '100%', sm: 160 } }}
                          />
                          <TextField label="Preferred Dates" size="small" fullWidth value={preferredDates} onChange={(e) => setPreferredDates(e.target.value)} />
                        </Stack>
                        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                          <TextField label="Preferred Time Slot" size="small" fullWidth value={preferredTimeSlots} onChange={(e) => setPreferredTimeSlots(e.target.value)} />
                          <TextField label="Reporting Location" size="small" fullWidth value={reportingLocation} onChange={(e) => setReportingLocation(e.target.value)} />
                        </Stack>
                        <TextField label="Accommodation Preference" size="small" value={accommodationPref} onChange={(e) => setAccommodationPref(e.target.value)} />
                        <Box>
                          <Typography variant="subtitle2" gutterBottom>
                            Preferred Darshan
                          </Typography>
                          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                            {['₹300 Special Entry Darshan', 'Slotted Sarva Darshan (SSD)', 'SRIVANI Trust Darshan', 'Senior Citizen Darshan'].map((d) => {
                              const active = selectedDarshans.includes(d);
                              return (
                                <Chip
                                  key={d}
                                  label={d}
                                  color={active ? 'primary' : 'default'}
                                  variant={active ? 'filled' : 'outlined'}
                                  onClick={() => setSelectedDarshans((p) => (active ? p.filter((x) => x !== d) : [...p, d]))}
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
                                  onClick={() => setSelectedSevas((p) => (active ? p.filter((x) => x !== s) : [...p, s]))}
                                />
                              );
                            })}
                          </Stack>
                        </Box>
                        <FormControlLabel
                          control={<Checkbox checked={consentGiven} onChange={(e) => setConsentGiven(e.target.checked)} />}
                          label="I give explicit consent to store these non-credential preferences."
                        />
                        <Button variant="contained" startIcon={<Add />} onClick={handleSaveProfile}>
                          Save Profile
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
                          <Card key={p.id} variant="outlined" sx={{ p: 2 }}>
                            <Stack direction="row" justifyContent="space-between" alignItems="center">
                              <Typography fontWeight={700}>{p.profileName}</Typography>
                              {p.isDefault && <Chip label="Default" size="small" color="primary" />}
                            </Stack>
                            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                              Pilgrims: {p.pilgrimCount} • Dates: {p.preferredDates.join(', ') || 'Flexible'}
                            </Typography>
                          </Card>
                        ))}
                      </Stack>
                    </CardContent>
                  </Card>
                </Grid>
              </Grid>
              </Stack>
            )}

            {/* 6: NOTIFICATION SETTINGS */}
            {activeTab === 6 && notifSettings && (
              <Card>
                <CardContent sx={{ p: 3 }}>
                  <Typography variant="h6" gutterBottom>
                    Notification Settings
                  </Typography>
                  <Stack spacing={1.5} sx={{ maxWidth: 520 }}>
                    <FormControlLabel
                      control={
                        <Switch
                          checked={notifSettings.oneDayReminder}
                          onChange={async (e) => setNotifSettings(await api.updateNotificationSettings({ oneDayReminder: e.target.checked }))}
                        />
                      }
                      label="One-day-before release reminders"
                    />
                    <FormControlLabel
                      control={
                        <Switch
                          checked={notifSettings.thirtyMinReminder}
                          onChange={async (e) => setNotifSettings(await api.updateNotificationSettings({ thirtyMinReminder: e.target.checked }))}
                        />
                      }
                      label="30-minute-before release reminders"
                    />
                    <FormControlLabel
                      control={
                        <Switch
                          checked={notifSettings.releaseLiveAlert}
                          onChange={async (e) => setNotifSettings(await api.updateNotificationSettings({ releaseLiveAlert: e.target.checked }))}
                        />
                      }
                      label="Release-live & official confirmation alerts"
                    />
                    <Divider />
                    <FormControlLabel
                      control={
                        <Switch
                          checked={notifSettings.desktopEnabled}
                          onChange={async (e) => setNotifSettings(await api.updateNotificationSettings({ desktopEnabled: e.target.checked }))}
                        />
                      }
                      label="Desktop notifications (SSE + Browser)"
                    />
                    <FormControlLabel
                      control={
                        <Switch
                          checked={notifSettings.emailEnabled}
                          onChange={async (e) => setNotifSettings(await api.updateNotificationSettings({ emailEnabled: e.target.checked }))}
                        />
                      }
                      label="Email notifications (SMTP)"
                    />
                    <FormControlLabel
                      control={
                        <Switch
                          checked={notifSettings.telegramEnabled}
                          onChange={async (e) => setNotifSettings(await api.updateNotificationSettings({ telegramEnabled: e.target.checked }))}
                        />
                      }
                      label="Telegram bot notifications"
                    />
                    <Box sx={{ pt: 1 }}>
                      <Button
                        variant="outlined"
                        onClick={() => {
                          if ('Notification' in window) {
                            Notification.requestPermission().then((p) => setToast(`Notification permission: ${p}`));
                          }
                        }}
                      >
                        Enable Browser Permission
                      </Button>
                    </Box>
                  </Stack>
                </CardContent>
              </Card>
            )}

            {/* 7: TTD KNOWLEDGE CENTRE & SOURCE VERIFICATION */}
            {activeTab === 7 && (
              <KnowledgeCentreView
                articles={knowledge}
                sources={sources}
                services={services}
                onToggleService={async (id, enabled) => {
                  await api.toggleService(id, enabled);
                  await loadAll();
                }}
              />
            )}

            {/* 8: PILGRIMAGE PLANNER */}
            {activeTab === 8 && <PilgrimagePlannerView />}
          </Container>
        </Box>

        {/* Mobile Bottom Navigation: Home | Releases | AI | Bookings | Profile */}
        {isMobile && (
          <Paper sx={{ position: 'fixed', bottom: 0, left: 0, right: 0, zIndex: 1200 }} elevation={4}>
            <BottomNavigation
              showLabels
              value={
                activeTab === 0 ? 0 : activeTab === 2 ? 1 : activeTab === 1 ? 2 : activeTab === 3 || activeTab === 4 ? 3 : 4
              }
              onChange={(_, newValue) => {
                const map = [0, 2, 1, 3, 5];
                setActiveTab(map[newValue] ?? 0);
              }}
            >
              <BottomNavigationAction label="Home" icon={<DashboardIcon />} />
              <BottomNavigationAction label="Releases" icon={<CalendarMonth />} />
              <BottomNavigationAction label="AI" icon={<AutoAwesome />} />
              <BottomNavigationAction label="Bookings" icon={<EventAvailable />} />
              <BottomNavigationAction label="Profile" icon={<Person />} />
            </BottomNavigation>
          </Paper>
        )}

        <BookingAssistantDialog
          open={assistantOpen}
          session={activeSession}
          onClose={() => setAssistantOpen(false)}
          onSessionUpdated={setActiveSession}
          onBookingConfirmed={loadAll}
        />

        <Snackbar open={Boolean(toast)} autoHideDuration={4500} onClose={() => setToast(null)} message={toast} />
      </Box>
    </ThemeProvider>
  );
}
