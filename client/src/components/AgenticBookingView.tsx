import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Divider,
  FormControl,
  Grid2 as Grid,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import {
  CheckCircle,
  Launch,
  Lock,
  OpenInBrowser,
  Payment,
  PlayArrow,
  Refresh,
  VerifiedUser,
} from '@mui/icons-material';
import { api, AgenticWorkflow, CloudBrowserSessionInfo } from '../services/api';
import { TTDServiceItem } from '../types/domain';
import { TTDAccountItem } from './TTDAccountsView';

interface Props {
  services: TTDServiceItem[];
  accounts: TTDAccountItem[];
  onRefreshBookings?: () => Promise<void>;
}

export const AgenticBookingView: React.FC<Props> = ({ services, accounts, onRefreshBookings }) => {
  const [workflows, setWorkflows] = useState<AgenticWorkflow[]>([]);
  const [selectedWf, setSelectedWf] = useState<AgenticWorkflow | null>(null);
  const [browserSession, setBrowserSession] = useState<CloudBrowserSessionInfo | null>(null);
  const [liveViewUrl, setLiveViewUrl] = useState<string | null>(null);
  const [liveViewExpiresAt, setLiveViewExpiresAt] = useState<string | null>(null);
  const [showEmbeddedLiveView, setShowEmbeddedLiveView] = useState(false);

  const [serviceId, setServiceId] = useState(services[0]?.id || 'suprabhatam');
  const [ttdAccountId, setTtdAccountId] = useState(accounts[0]?.id || '');
  const [bookingMonth, setBookingMonth] = useState('April 2027');
  const [preferredDate, setPreferredDate] = useState('2027-04-15');
  const [pilgrimCount, setPilgrimCount] = useState(2);

  const [bookingReference, setBookingReference] = useState('');
  const [confirmationEvidence, setConfirmationEvidence] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const loadWorkflows = useCallback(async () => {
    try {
      const list = await api.getWorkflows();
      setWorkflows(list);
      if (list.length > 0 && !selectedWf) {
        setSelectedWf(list[0]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load workflows');
    }
  }, [selectedWf]);

  useEffect(() => {
    void loadWorkflows();
  }, [loadWorkflows]);

  useEffect(() => {
    if (!ttdAccountId && accounts.length > 0) {
      setTtdAccountId(accounts[0].id);
    }
  }, [accounts, ttdAccountId]);

  const refreshSelected = useCallback(async (wfId: string, sessionId?: string | null) => {
    const list = await api.getWorkflows();
    setWorkflows(list);
    const updated = list.find((w) => w.workflowId === wfId) || null;
    setSelectedWf(updated);
    const sId = sessionId ?? updated?.browserSessionId;
    if (sId) {
      try {
        const s = await api.getBrowserSession(sId);
        setBrowserSession(s);
      } catch {
        setBrowserSession(null);
      }
    }
  }, []);

  const handleLoadLiveView = async (sessionId: string) => {
    setBusy(true);
    setError(null);
    try {
      const lv = await api.getBrowserLiveView(sessionId);
      setLiveViewUrl(lv.liveViewUrl);
      setLiveViewExpiresAt(lv.expiresAt);
      setShowEmbeddedLiveView(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load short-lived live view');
    } finally {
      setBusy(false);
    }
  };

  const handleReconnect = async (sessionId: string) => {
    setBusy(true);
    setError(null);
    try {
      const s = await api.reconnectBrowserSession(sessionId);
      setBrowserSession(s);
      setInfo(`Session ${s.status === 'EXPIRED' ? 'expired' : 'reconnected'} (${s.status}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reconnect session');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateWorkflow = async () => {
    setBusy(true);
    setError(null);
    try {
      const wf = await api.createWorkflow({
        serviceId,
        bookingMonth,
        preferredDate,
        pilgrimCount,
        ttdAccountId: ttdAccountId || undefined,
      });
      setSelectedWf(wf);
      setBrowserSession(null);
      setInfo(`Agentic workflow created for ${wf.serviceName} (${wf.state}).`);
      await loadWorkflows();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create workflow');
    } finally {
      setBusy(false);
    }
  };

  const runStep = async (action: string, extra: Record<string, unknown> = {}) => {
    if (!selectedWf) return;
    setBusy(true);
    setError(null);
    try {
      await api.stepWorkflow(selectedWf.workflowId, { action, ...extra });
      await refreshSelected(selectedWf.workflowId);
      if (action === 'verifyConfirmation' && onRefreshBookings) {
        await onRefreshBookings();
      }
      setInfo(`Completed step: ${action}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Step ${action} failed`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card variant="outlined" sx={{ mt: 3 }}>
      <CardContent sx={{ p: 3 }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={{ sm: 'center' }} sx={{ mb: 2 }}>
          <Box>
            <Typography variant="h6" fontWeight={700}>
              Agentic Booking Execution (Human-Supervised)
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Persistent 24-state workflow with isolated per-account cloud browser sessions, HITL OTP/CAPTCHA pause, explicit approval, and payment handoff.
            </Typography>
          </Box>
          <Button startIcon={<Refresh />} size="small" onClick={() => void loadWorkflows()} disabled={busy}>
            Refresh
          </Button>
        </Stack>

        {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>{error}</Alert>}
        {info && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setInfo(null)}>{info}</Alert>}

        <Grid container spacing={2} sx={{ mb: 3 }}>
          <Grid size={{ xs: 12, md: 3 }}>
            <FormControl fullWidth size="small">
              <InputLabel>TTD Service</InputLabel>
              <Select value={serviceId} label="TTD Service" onChange={(e) => setServiceId(e.target.value)}>
                {services.map((s) => (
                  <MenuItem key={s.id} value={s.id}>{s.name}</MenuItem>
                ))}
              </Select>
            </FormControl>
          </Grid>
          <Grid size={{ xs: 12, md: 3 }}>
            <FormControl fullWidth size="small">
              <InputLabel>TTD Account</InputLabel>
              <Select value={ttdAccountId} label="TTD Account" onChange={(e) => setTtdAccountId(e.target.value)}>
                {accounts.map((a) => (
                  <MenuItem key={a.id} value={a.id}>{a.friendlyName} ({a.accountRole})</MenuItem>
                ))}
              </Select>
            </FormControl>
          </Grid>
          <Grid size={{ xs: 6, md: 2 }}>
            <TextField fullWidth size="small" label="Quota Month" value={bookingMonth} onChange={(e) => setBookingMonth(e.target.value)} />
          </Grid>
          <Grid size={{ xs: 6, md: 2 }}>
            <TextField fullWidth size="small" label="Preferred Date" value={preferredDate} onChange={(e) => setPreferredDate(e.target.value)} />
          </Grid>
          <Grid size={{ xs: 12, md: 2 }}>
            <Button
              fullWidth
              variant="contained"
              startIcon={<PlayArrow />}
              disabled={busy || !ttdAccountId}
              onClick={() => void handleCreateWorkflow()}
              sx={{ height: 40 }}
            >
              Start Agent
            </Button>
          </Grid>
        </Grid>

        {workflows.length > 0 && (
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mb: 2 }}>
            {workflows.slice(0, 6).map((w) => (
              <Chip
                key={w.workflowId}
                label={`${w.serviceName} (${w.ttdAccountName || 'No Account'}) • ${w.state}`}
                color={selectedWf?.workflowId === w.workflowId ? 'primary' : 'default'}
                onClick={() => {
                  setSelectedWf(w);
                  if (w.browserSessionId) {
                    void api.getBrowserSession(w.browserSessionId).then(setBrowserSession).catch(() => setBrowserSession(null));
                  } else {
                    setBrowserSession(null);
                  }
                }}
              />
            ))}
          </Stack>
        )}

        {selectedWf && (
          <Paper variant="outlined" sx={{ p: 2.5 }}>
            <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={{ sm: 'center' }} sx={{ mb: 2 }}>
              <Box>
                <Typography variant="subtitle1" fontWeight={700}>
                  {selectedWf.serviceName} — {selectedWf.ttdAccountName || 'Unassigned Account'}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  Workflow ID: {selectedWf.workflowId} • Quota: {selectedWf.bookingMonth || 'TBD'} • Date: {selectedWf.preferredDate || 'TBD'} • Pilgrims: {selectedWf.pilgrimCount}
                </Typography>
              </Box>
              <Chip label={selectedWf.state} color={selectedWf.state === 'CONFIRMED' ? 'success' : selectedWf.state === 'FAILED' ? 'error' : 'primary'} />
            </Stack>

            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mb: 2 }}>
              <Button size="small" variant="outlined" startIcon={<OpenInBrowser />} disabled={busy || !selectedWf.ttdAccountId} onClick={() => void runStep('createBrowserSession')}>
                1. Launch Cloud Browser
              </Button>
              <Button size="small" variant="outlined" disabled={busy || !selectedWf.browserSessionId} onClick={() => void runStep('checkAvailability')}>
                2. Check Availability
              </Button>
              <Button size="small" variant="outlined" color="warning" startIcon={<Lock />} disabled={busy || !selectedWf.browserSessionId} onClick={() => void runStep('pauseForAuth', { reason: 'OTP_REQUIRED' })}>
                Pause for OTP/Auth
              </Button>
              <Button size="small" variant="outlined" color="success" disabled={busy} onClick={() => void runStep('resumeAfterAuth')}>
                3. Resume After Auth
              </Button>
              <Button size="small" variant="outlined" disabled={busy} onClick={() => void runStep('requestApproval', { displayedAmountInr: 300 })}>
                4. Prepare Review
              </Button>
              <Button size="small" variant="contained" color="primary" startIcon={<VerifiedUser />} disabled={busy || selectedWf.state !== 'AWAITING_USER_APPROVAL'} onClick={() => void runStep('approveAndSubmit', { userApproved: true })}>
                5. Approve & Submit
              </Button>
              <Button size="small" variant="contained" color="secondary" startIcon={<Payment />} disabled={busy || selectedWf.state !== 'BOOKING_SUBMITTED'} onClick={() => void runStep('requestPaymentHandoff')}>
                6. Payment Handoff
              </Button>
            </Stack>

            {browserSession && (
              <Alert severity={browserSession.status === 'PAUSED_FOR_HUMAN' || browserSession.status === 'MANUAL_HANDOFF' || browserSession.status === 'EXPIRED' ? 'warning' : 'info'} sx={{ mb: 2 }}>
                <Typography variant="body2" fontWeight={600}>
                  Browser Session ({browserSession.accountRole} • {browserSession.mode}) — Status: {browserSession.status}
                  {browserSession.pauseReason ? ` • ${browserSession.pauseReason}` : ''}
                </Typography>
                <Typography variant="caption" display="block" color="text.secondary">
                  Expires: {new Date(browserSession.expiresAt).toLocaleTimeString()}
                  {browserSession.providerName ? ` • Provider: ${browserSession.providerName}` : ''}
                </Typography>
                {browserSession.pauseMessage && (
                  <Typography variant="caption" display="block" sx={{ mt: 0.5 }}>{browserSession.pauseMessage}</Typography>
                )}
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ mt: 1.5 }} flexWrap="wrap" useFlexGap>
                  {browserSession.liveViewAvailable && (
                    <Button size="small" variant="contained" color="primary" startIcon={<OpenInBrowser />} disabled={busy} onClick={() => void handleLoadLiveView(browserSession.id)}>
                      {showEmbeddedLiveView ? 'Refresh Live View' : 'Open Interactive Live View'}
                    </Button>
                  )}
                  <Button size="small" variant="outlined" startIcon={<Refresh />} disabled={busy} onClick={() => void handleReconnect(browserSession.id)}>
                    Reconnect Session
                  </Button>
                  <Button size="small" variant="outlined" startIcon={<Launch />} href={liveViewUrl || browserSession.currentUrl} target="_blank" rel="noreferrer">
                    Open in New Tab
                  </Button>
                </Stack>

                {showEmbeddedLiveView && liveViewUrl && (
                  <Box sx={{ mt: 2 }}>
                    <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 0.5 }}>
                      Interactive Cloud Browser (short-lived access expires {liveViewExpiresAt ? new Date(liveViewExpiresAt).toLocaleTimeString() : 'soon'}). Complete OTP / CAPTCHA / Payment directly below, then click Resume.
                    </Typography>
                    <Box
                      component="iframe"
                      src={liveViewUrl}
                      title="TTD Remote Cloud Browser Live View"
                      allow="clipboard-read; clipboard-write"
                      sx={{
                        width: '100%',
                        height: { xs: 420, sm: 520 },
                        border: '1px solid rgba(0,0,0,0.2)',
                        borderRadius: 1,
                        backgroundColor: '#fff',
                      }}
                    />
                  </Box>
                )}

                {browserSession.lastScreenshotBase64 && (
                  <Box component="img" src={`data:image/png;base64,${browserSession.lastScreenshotBase64}`} alt="Cloud Browser Snapshot" sx={{ mt: 1.5, maxWidth: '100%', maxHeight: 240, borderRadius: 1, border: '1px solid rgba(0,0,0,0.12)' }} />
                )}
              </Alert>
            )}

            <Divider sx={{ my: 2 }} />
            <Typography variant="subtitle2" fontWeight={700} sx={{ mb: 1 }}>
              7. Official Confirmation Verification (Required Before Marking Confirmed)
            </Typography>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
              <TextField size="small" label="Booking Reference (e.g. TTD-998812)" value={bookingReference} onChange={(e) => setBookingReference(e.target.value)} />
              <TextField size="small" fullWidth label="Confirmation Evidence (Email / Portal Receipt)" value={confirmationEvidence} onChange={(e) => setConfirmationEvidence(e.target.value)} />
              <Button
                variant="contained"
                color="success"
                startIcon={<CheckCircle />}
                disabled={busy || !bookingReference || !confirmationEvidence}
                onClick={() => void runStep('verifyConfirmation', { bookingReference, confirmationEvidence })}
              >
                Verify & Save
              </Button>
            </Stack>
          </Paper>
        )}
      </CardContent>
    </Card>
  );
};
