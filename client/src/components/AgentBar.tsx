import React, { useState } from 'react';
import {
  AutoAwesome,
  Send,
  Launch,
} from '@mui/icons-material';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  IconButton,
  InputAdornment,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { api } from '../services/api';

interface Props {
  onLaunchAssistant: (params: { serviceId: string; serviceName: string; releaseId?: string; preferredDate?: string }) => void;
  onNavigateTab: (tab: number) => void;
}

const SAMPLE_PROMPTS = [
  'Find the next Srivari Seva release.',
  'Show all upcoming TTD booking releases.',
  'Prepare for ₹300 Special Entry Darshan on February 15.',
  'Did my booking get confirmed?',
];

export const AgentBar: React.FC<Props> = ({ onLaunchAssistant, onNavigateTab }) => {
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [answer, setAnswer] = useState<{
    reply: string;
    suggestedAction?: {
      type: string;
      serviceId?: string;
      releaseId?: string;
      preferredDate?: string;
    };
  } | null>(null);

  const handleAsk = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    setLoading(true);
    try {
      const res = await api.askAgent(trimmed);
      setAnswer(res);
    } catch (err) {
      setAnswer({ reply: err instanceof Error ? err.message : 'Unable to process query.' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card sx={{ mb: 3, background: 'linear-gradient(135deg, #FFF8F2 0%, #FFFFFF 100%)', border: '1px solid #F0DFCE' }}>
      <CardContent sx={{ p: 2.5 }}>
        <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 1.5 }}>
          <AutoAwesome color="primary" fontSize="small" />
          <Typography variant="subtitle1" fontWeight={700}>
            Ask TTD Seva Companion
          </Typography>
          <Chip label="IST (Asia/Kolkata)" size="small" variant="outlined" />
        </Stack>

        <TextField
          fullWidth
          size="small"
          placeholder='Ask anything, e.g. "Check whether February Darshan tickets have been released"'
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleAsk(query);
          }}
          InputProps={{
            sx: { borderRadius: 999, bgcolor: '#FFFFFF' },
            endAdornment: (
              <InputAdornment position="end">
                <IconButton
                  color="primary"
                  onClick={() => handleAsk(query)}
                  disabled={loading}
                  aria-label="Send query"
                >
                  {loading ? <CircularProgress size={20} /> : <Send fontSize="small" />}
                </IconButton>
              </InputAdornment>
            ),
          }}
        />

        <Stack direction="row" spacing={1} sx={{ mt: 1.5, flexWrap: 'wrap', gap: 1 }}>
          {SAMPLE_PROMPTS.map((p) => (
            <Chip
              key={p}
              label={p}
              size="small"
              onClick={() => {
                setQuery(p);
                handleAsk(p);
              }}
              sx={{ bgcolor: '#FFF0E0', '&:hover': { bgcolor: '#FFE1C4' } }}
            />
          ))}
        </Stack>

        {answer && (
          <Alert
            severity="info"
            icon={<AutoAwesome fontSize="small" />}
            sx={{ mt: 2, borderRadius: 3, bgcolor: '#F5F0FF', color: '#2B2142', '& .MuiAlert-icon': { color: '#52437B' } }}
            action={
              answer.suggestedAction?.type === 'open_booking_assistant' ? (
                <Button
                  size="small"
                  variant="contained"
                  color="primary"
                  startIcon={<Launch />}
                  onClick={() =>
                    onLaunchAssistant({
                      serviceId: answer.suggestedAction?.serviceId || 'sed-300',
                      serviceName: 'Guided TTD Booking',
                      releaseId: answer.suggestedAction?.releaseId,
                      preferredDate: answer.suggestedAction?.preferredDate,
                    })
                  }
                >
                  Launch Assistant
                </Button>
              ) : answer.suggestedAction?.type === 'view_calendar' ? (
                <Button size="small" onClick={() => onNavigateTab(1)}>
                  Open Calendar
                </Button>
              ) : answer.suggestedAction?.type === 'view_history' ? (
                <Button size="small" onClick={() => onNavigateTab(3)}>
                  View History
                </Button>
              ) : undefined
            }
          >
            <Box sx={{ whiteSpace: 'pre-line', fontSize: '0.9rem' }}>{answer.reply}</Box>
          </Alert>
        )}
      </CardContent>
    </Card>
  );
};
