import React, { useState } from 'react';
import { AutoAwesome, Launch, OpenInNew, Send } from '@mui/icons-material';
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
  onLaunchAssistant: (params: {
    serviceId: string;
    serviceName: string;
    releaseId?: string;
    preferredDate?: string;
  }) => void;
  onNavigateTab: (tab: number) => void;
}

const SAMPLE_PROMPTS = [
  'Find the next Srivari Seva release.',
  'Show all upcoming TTD booking releases.',
  'Prepare for ₹300 Special Entry Darshan on February 15.',
  'What is the TTD dress code and Alipiri travel buffer?',
];

export const AgentBar: React.FC<Props> = ({ onLaunchAssistant, onNavigateTab }) => {
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [answer, setAnswer] = useState<{
    reply: string;
    language?: string;
    toolsUsed?: string[];
    citations?: Array<{ title: string; url: string }>;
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
    <Card sx={{ mb: 3 }}>
      <CardContent sx={{ p: 2.5 }}>
        <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 1.5 }} flexWrap="wrap" useFlexGap>
          <AutoAwesome color="primary" fontSize="small" />
          <Typography variant="subtitle1" fontWeight={700}>
            TTD AI Assistant
          </Typography>
          <Chip label="English • తెలుగు • தமிழ்" size="small" color="secondary" variant="outlined" />
        </Stack>

        <TextField
          fullWidth
          size="small"
          placeholder='Ask in English, Telugu, or Tamil (e.g. "Find the next Srivari Seva release")'
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleAsk(query);
          }}
          InputProps={{
            sx: { borderRadius: 999 },
            endAdornment: (
              <InputAdornment position="end">
                <IconButton color="primary" onClick={() => handleAsk(query)} disabled={loading} aria-label="Send query">
                  {loading ? <CircularProgress size={20} /> : <Send fontSize="small" />}
                </IconButton>
              </InputAdornment>
            ),
          }}
        />

        <Stack direction="row" spacing={1} sx={{ mt: 1.5, flexWrap: 'wrap', gap: 1 }}>
          {SAMPLE_PROMPTS.map((p) => (
            <Chip key={p} label={p} size="small" variant="outlined" onClick={() => { setQuery(p); handleAsk(p); }} />
          ))}
        </Stack>

        {answer && (
          <Alert
            severity="info"
            icon={<AutoAwesome fontSize="small" />}
            sx={{ mt: 2, borderRadius: 3 }}
            action={
              answer.suggestedAction?.type === 'open_booking_assistant' ? (
                <Button
                  size="small"
                  variant="contained"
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
                  Prepare
                </Button>
              ) : answer.suggestedAction?.type === 'view_calendar' ? (
                <Button size="small" onClick={() => onNavigateTab(2)}>
                  Calendar
                </Button>
              ) : answer.suggestedAction?.type === 'view_history' ? (
                <Button size="small" onClick={() => onNavigateTab(4)}>
                  History
                </Button>
              ) : answer.suggestedAction?.type === 'view_knowledge' ? (
                <Button size="small" onClick={() => onNavigateTab(7)}>
                  Knowledge
                </Button>
              ) : undefined
            }
          >
            <Box sx={{ whiteSpace: 'pre-line', fontSize: '0.9rem' }}>{answer.reply}</Box>
            {answer.citations && answer.citations.length > 0 && (
              <Stack direction="row" spacing={1} sx={{ mt: 1 }} flexWrap="wrap" useFlexGap>
                {answer.citations.map((c) => (
                  <Chip
                    key={c.url + c.title}
                    component="a"
                    href={c.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    clickable
                    size="small"
                    icon={<OpenInNew sx={{ fontSize: 13 }} />}
                    label={c.title}
                  />
                ))}
              </Stack>
            )}
          </Alert>
        )}
      </CardContent>
    </Card>
  );
};
