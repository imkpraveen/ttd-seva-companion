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
  AutoAwesome,
  CheckCircle,
  Launch,
  NotificationsActive,
  PersonAdd,
  Refresh,
  Send,
} from '@mui/icons-material';
import { AgentTaskItem, api, FamilyApplicantItem } from '../services/api';
import { TTDAccountItem } from './TTDAccountsView';

interface Props {
  accounts: TTDAccountItem[];
  onRefreshAll?: () => Promise<void>;
}

export const AgentCommandCentreView: React.FC<Props> = ({ accounts, onRefreshAll }) => {
  const [command, setCommand] = useState('Apply for April e-DIP using both accounts');
  const [agentReply, setAgentReply] = useState<string | null>(null);
  const [tasks, setTasks] = useState<AgentTaskItem[]>([]);
  const [applicants, setApplicants] = useState<FamilyApplicantItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  // Family Applicant Form State
  const [appAccountId, setAppAccountId] = useState(accounts[0]?.id || '');
  const [fullName, setFullName] = useState('');
  const [age, setAge] = useState(32);
  const [gender, setGender] = useState<'Male' | 'Female' | 'Other'>('Male');
  const [idProofType, setIdProofType] = useState('Aadhaar_Masked');
  const [idProofLast4, setIdProofLast4] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactEmail, setContactEmail] = useState('');

  // Task Update Inputs
  const [ackRefs, setAckRefs] = useState<Record<string, string>>({});
  const [bookingRefs, setBookingRefs] = useState<Record<string, string>>({});
  const [channelTestResult, setChannelTestResult] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [tList, aList] = await Promise.all([api.getAgentTasks(), api.getApplicants()]);
      setTasks(tList);
      setApplicants(aList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load command centre data');
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!appAccountId && accounts.length > 0) {
      setAppAccountId(accounts[0].id);
    }
  }, [accounts, appAccountId]);

  const handleRunCommand = async () => {
    if (!command.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.askAgent(command);
      setAgentReply(res.reply);
      await loadData();
      if (onRefreshAll) await onRefreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Agent command failed');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveApplicant = async () => {
    const acc = accounts.find((a) => a.id === appAccountId);
    if (!acc) {
      setError('Select a TTD account first.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.saveApplicant({
        ttdAccountId: acc.id,
        accountRole: acc.accountRole === 'secondary' ? 'secondary' : 'primary',
        fullName,
        age,
        gender,
        idProofType,
        idProofLast4,
        contactPhone,
        contactEmail,
        isOwner: acc.accountRole === 'primary',
        consentGiven: true,
      });
      setFullName('');
      setIdProofLast4('');
      setInfo(`Saved applicant profile under ${acc.friendlyName} (${acc.accountRole}).`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save applicant');
    } finally {
      setBusy(false);
    }
  };

  const handleAdvance = async (taskId: string, payload: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await api.advanceAgentTask(taskId, payload);
      await loadData();
      if (payload.toState === 'CONFIRMED' && onRefreshAll) {
        await onRefreshAll();
      }
      setInfo(`Task updated to ${String(payload.toState)}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not advance task');
    } finally {
      setBusy(false);
    }
  };

  const handleTestChannel = async (channel: 'in_app' | 'email' | 'sms' | 'telegram') => {
    setBusy(true);
    try {
      const res = await api.testNotificationChannel(channel);
      setChannelTestResult(`${res.channel.toUpperCase()}: ${res.delivered ? 'DELIVERED' : 'NOT DELIVERED'} — ${res.detail}`);
    } catch (err) {
      setChannelTestResult(err instanceof Error ? err.message : 'Channel test failed');
    } finally {
      setBusy(false);
    }
  };

  const eDipTasks = tasks.filter((t) => t.serviceId === 'edip-electronic-dip');
  const pendingHumanTasks = tasks.filter((t) =>
    ['ANNOUNCED', 'REGISTRATION_OPEN', 'APPLICATION_PREPARED', 'AWAITING_HUMAN_ACTION', 'SELECTED', 'PAYMENT_PENDING'].includes(t.state)
  );

  return (
    <Stack spacing={3}>
      {/* 1. AGENT COMMAND BAR */}
      <Card variant="outlined">
        <CardContent sx={{ p: 3 }}>
          <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }}>
            <Stack direction="row" spacing={1} alignItems="center">
              <AutoAwesome color="primary" />
              <Typography variant="h6" fontWeight={700}>
                Personal TTD AI Agent Command Centre
              </Typography>
            </Stack>
            <Button size="small" startIcon={<Refresh />} onClick={() => void loadData()} disabled={busy}>
              Refresh
            </Button>
          </Stack>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            Permanent e-DIP Rule: <strong>ALWAYS APPLY FOR EVERY ELIGIBLE CYCLE (ALL_SEVAS_ALL_DATES)</strong> • Browser Mode: <strong>MANUAL_HANDOFF</strong>
          </Typography>

          {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>{error}</Alert>}
          {info && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setInfo(null)}>{info}</Alert>}

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
            <TextField
              fullWidth
              size="small"
              label="Natural-Language Instruction"
              value={command}
              onChange={(e) => setCommand(e.target.value)}
            />
            <Button variant="contained" startIcon={<Send />} disabled={busy} onClick={() => void handleRunCommand()}>
              Execute
            </Button>
          </Stack>
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mt: 1.5 }}>
            {[
              'Apply for the next e-DIP cycle.',
              'Apply for April e-DIP using both accounts.',
              'Check Srivari Seva registration.',
              'Book Special Entry Darshan if tickets become available.',
            ].map((preset) => (
              <Chip key={preset} size="small" label={preset} onClick={() => setCommand(preset)} />
            ))}
          </Stack>

          {agentReply && (
            <Alert severity="info" sx={{ mt: 2, whiteSpace: 'pre-wrap' }}>
              {agentReply}
            </Alert>
          )}
        </CardContent>
      </Card>

      {/* 2. ACTIVE TASKS & PENDING HUMAN ACTIONS & e-DIP MONITORING */}
      <Card variant="outlined">
        <CardContent sx={{ p: 3 }}>
          <Typography variant="h6" fontWeight={700} sx={{ mb: 1 }}>
            Active Tasks & Pending Human Actions ({pendingHumanTasks.length} pending • {eDipTasks.length} e-DIP)
          </Typography>
          <Stack spacing={2}>
            {tasks.map((t) => (
              <Paper key={t.taskId} variant="outlined" sx={{ p: 2 }}>
                <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" spacing={1} sx={{ mb: 1 }}>
                  <Box>
                    <Typography fontWeight={700}>
                      {t.serviceName} — {t.cycleKey} ({t.ttdAccountName} • {t.accountRole.toUpperCase()})
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      Preference: {t.selectionPreference} • Applicants: {t.applicantNames.join(', ') || 'None linked'} • Mode: {t.browserMode}
                    </Typography>
                  </Box>
                  <Stack direction="row" spacing={1} alignItems="center">
                    <Chip size="small" label={t.state} color={t.state === 'CONFIRMED' ? 'success' : t.state === 'NOT_SELECTED' ? 'default' : 'primary'} />
                    {t.lotteryResult !== 'NOT_APPLICABLE' && (
                      <Chip size="small" variant="outlined" label={`Lottery: ${t.lotteryResult}`} />
                    )}
                  </Stack>
                </Stack>

                <Typography variant="body2" sx={{ mb: 1 }}>
                  <strong>Next Action:</strong> {t.nextAction}
                </Typography>

                <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mb: 1.5 }}>
                  <Button size="small" variant="outlined" startIcon={<Launch />} href={t.officialPortalUrl} target="_blank" rel="noreferrer">
                    Open TTD Portal (Manual Handoff)
                  </Button>
                  {t.approvalRequired && !t.approvalGranted && (
                    <Button
                      size="small"
                      variant="contained"
                      color="primary"
                      disabled={busy}
                      onClick={() => void handleAdvance(t.taskId, { toState: 'AWAITING_HUMAN_ACTION', reason: 'Owner explicitly approved booking preparation', approvalGranted: true })}
                    >
                      Approve Preparation
                    </Button>
                  )}
                  {t.serviceId === 'edip-electronic-dip' && (
                    <>
                      <Button
                        size="small"
                        variant="outlined"
                        color="success"
                        disabled={busy}
                        onClick={() => void handleAdvance(t.taskId, { toState: 'SELECTED', reason: 'Official e-DIP result: SELECTED', paymentDeadline: 'Within 48 hours of allotment' })}
                      >
                        Mark Selected
                      </Button>
                      <Button
                        size="small"
                        variant="outlined"
                        disabled={busy}
                        onClick={() => void handleAdvance(t.taskId, { toState: 'NOT_SELECTED', reason: 'Official e-DIP result: NOT_SELECTED' })}
                      >
                        Mark Not Selected
                      </Button>
                    </>
                  )}
                </Stack>

                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ mb: 1 }}>
                  <TextField
                    size="small"
                    label="Acknowledgement Ref"
                    value={ackRefs[t.taskId] ?? t.acknowledgementRef ?? ''}
                    onChange={(e) => setAckRefs((prev) => ({ ...prev, [t.taskId]: e.target.value }))}
                  />
                  <Button
                    size="small"
                    variant="outlined"
                    disabled={busy || !(ackRefs[t.taskId] || t.acknowledgementRef)}
                    onClick={() =>
                      void handleAdvance(t.taskId, {
                        toState: 'APPLICATION_SUBMITTED',
                        reason: 'Saved official acknowledgement reference',
                        approvalGranted: true,
                        acknowledgementRef: ackRefs[t.taskId] || t.acknowledgementRef,
                      })
                    }
                  >
                    Save Acknowledgement
                  </Button>
                  <TextField
                    size="small"
                    label="Confirmed Booking Ref"
                    value={bookingRefs[t.taskId] ?? t.bookingReference ?? ''}
                    onChange={(e) => setBookingRefs((prev) => ({ ...prev, [t.taskId]: e.target.value }))}
                  />
                  <Button
                    size="small"
                    variant="contained"
                    color="success"
                    startIcon={<CheckCircle />}
                    disabled={busy || !(bookingRefs[t.taskId] || t.bookingReference)}
                    onClick={() =>
                      void handleAdvance(t.taskId, {
                        toState: 'CONFIRMED',
                        reason: 'Owner verified official confirmation',
                        approvalGranted: true,
                        bookingReference: bookingRefs[t.taskId] || t.bookingReference,
                        confirmationEvidence: 'Owner verified official TTD confirmation receipt',
                      })
                    }
                  >
                    Confirm & Save History
                  </Button>
                </Stack>

                <Divider sx={{ my: 1 }} />
                <Typography variant="caption" color="text.secondary">
                  <strong>Agent Activity Timeline:</strong>{' '}
                  {t.timeline.map((e) => `${e.to} (${e.reason})`).join(' → ')}
                </Typography>
              </Paper>
            ))}
            {tasks.length === 0 && (
              <Typography variant="body2" color="text.secondary">
                No agent tasks yet. Enter an instruction above (e.g. "Apply for April e-DIP using both accounts").
              </Typography>
            )}
          </Stack>
        </CardContent>
      </Card>

      {/* 3. FAMILY APPLICANT MANAGER (SEPARATE PRIMARY & SECONDARY PROFILES) */}
      <Card variant="outlined">
        <CardContent sx={{ p: 3 }}>
          <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1.5 }}>
            <PersonAdd color="primary" />
            <Typography variant="h6" fontWeight={700}>
              Family Applicant Manager (Primary Owner & Secondary Family)
            </Typography>
          </Stack>
          <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 2 }}>
            Passwords, OTPs, full 12-digit Aadhaar numbers, and payment cards are strictly blocked.
          </Typography>
          <Grid container spacing={1.5} sx={{ mb: 2 }}>
            <Grid size={{ xs: 12, sm: 3 }}>
              <FormControl fullWidth size="small">
                <InputLabel>TTD Account</InputLabel>
                <Select value={appAccountId} label="TTD Account" onChange={(e) => setAppAccountId(e.target.value)}>
                  {accounts.map((a) => (
                    <MenuItem key={a.id} value={a.id}>{a.friendlyName} ({a.accountRole})</MenuItem>
                  ))}
                </Select>
              </FormControl>
            </Grid>
            <Grid size={{ xs: 12, sm: 3 }}>
              <TextField fullWidth size="small" label="Applicant Full Name" value={fullName} onChange={(e) => setFullName(e.target.value)} />
            </Grid>
            <Grid size={{ xs: 6, sm: 1 }}>
              <TextField fullWidth size="small" type="number" label="Age" value={age} onChange={(e) => setAge(Number(e.target.value))} />
            </Grid>
            <Grid size={{ xs: 6, sm: 2 }}>
              <FormControl fullWidth size="small">
                <InputLabel>Gender</InputLabel>
                <Select value={gender} label="Gender" onChange={(e) => setGender(e.target.value as 'Male' | 'Female' | 'Other')}>
                  <MenuItem value="Male">Male</MenuItem>
                  <MenuItem value="Female">Female</MenuItem>
                  <MenuItem value="Other">Other</MenuItem>
                </Select>
              </FormControl>
            </Grid>
            <Grid size={{ xs: 6, sm: 1.5 }}>
              <FormControl fullWidth size="small">
                <InputLabel>ID Type</InputLabel>
                <Select value={idProofType} label="ID Type" onChange={(e) => setIdProofType(e.target.value)}>
                  <MenuItem value="Aadhaar_Masked">Aadhaar (Last 4)</MenuItem>
                  <MenuItem value="Passport">Passport</MenuItem>
                  <MenuItem value="VoterID">Voter ID</MenuItem>
                  <MenuItem value="PAN">PAN</MenuItem>
                </Select>
              </FormControl>
            </Grid>
            <Grid size={{ xs: 6, sm: 1.5 }}>
              <TextField fullWidth size="small" label="ID Last 4" value={idProofLast4} onChange={(e) => setIdProofLast4(e.target.value)} />
            </Grid>
            <Grid size={{ xs: 12, sm: 4 }}>
              <TextField fullWidth size="small" label="Contact Phone" value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} />
            </Grid>
            <Grid size={{ xs: 12, sm: 5 }}>
              <TextField fullWidth size="small" label="Contact Email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} />
            </Grid>
            <Grid size={{ xs: 12, sm: 3 }}>
              <Button fullWidth variant="contained" disabled={busy || !fullName || !idProofLast4 || !contactEmail} onClick={() => void handleSaveApplicant()} sx={{ height: 40 }}>
                Save Applicant
              </Button>
            </Grid>
          </Grid>

          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
            {applicants.map((ap) => (
              <Chip
                key={ap.id}
                label={`${ap.fullName} (${ap.age}/${ap.gender}) • ${ap.accountRole.toUpperCase()} • ${ap.idProofType} ****${ap.idProofLast4}`}
                variant="outlined"
              />
            ))}
          </Stack>
        </CardContent>
      </Card>

      {/* 4. NOTIFICATION DELIVERY TESTING */}
      <Card variant="outlined">
        <CardContent sx={{ p: 3 }}>
          <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1.5 }}>
            <NotificationsActive color="primary" />
            <Typography variant="h6" fontWeight={700}>
              Notification Delivery Verification
            </Typography>
          </Stack>
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
            <Button size="small" variant="outlined" disabled={busy} onClick={() => void handleTestChannel('in_app')}>Test In-App</Button>
            <Button size="small" variant="outlined" disabled={busy} onClick={() => void handleTestChannel('email')}>Test Email</Button>
            <Button size="small" variant="outlined" disabled={busy} onClick={() => void handleTestChannel('sms')}>Test SMS</Button>
            <Button size="small" variant="outlined" disabled={busy} onClick={() => void handleTestChannel('telegram')}>Test Telegram</Button>
          </Stack>
          {channelTestResult && (
            <Alert severity="info" sx={{ mt: 1.5 }}>{channelTestResult}</Alert>
          )}
        </CardContent>
      </Card>
    </Stack>
  );
};
