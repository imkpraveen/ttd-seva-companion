import React from 'react';
import { MenuBook, OpenInNew, VerifiedUser } from '@mui/icons-material';
import {
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Grid2 as Grid,
  List,
  ListItem,
  ListItemText,
  Stack,
  Switch,
  Typography,
} from '@mui/material';
import { KnowledgeArticle } from '../services/api';
import { SourceCheckStatus, TTDServiceItem } from '../types/domain';

interface Props {
  articles: KnowledgeArticle[];
  sources: SourceCheckStatus[];
  services: TTDServiceItem[];
  onToggleService: (id: string, enabled: boolean) => void;
}

export const KnowledgeCentreView: React.FC<Props> = ({
  articles,
  sources,
  services,
  onToggleService,
}) => {
  return (
    <Grid container spacing={3}>
      <Grid size={{ xs: 12 }}>
        <Card>
          <CardContent sx={{ p: 3 }}>
            <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 2 }}>
              <MenuBook color="primary" />
              <Typography variant="h6">TTD Knowledge Centre</Typography>
            </Stack>
            <Grid container spacing={2}>
              {articles.map((art) => (
                <Grid size={{ xs: 12, md: 6 }} key={art.id}>
                  <Card variant="outlined" sx={{ height: '100%', p: 1 }}>
                    <CardContent>
                      <Chip label={art.category.replace('_', ' ').toUpperCase()} size="small" color="secondary" sx={{ mb: 1 }} />
                      <Typography variant="subtitle1" fontWeight={700} gutterBottom>
                        {art.title}
                      </Typography>
                      <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
                        {art.summary}
                      </Typography>
                      <List dense disablePadding>
                        {art.details.map((d, idx) => (
                          <ListItem key={idx} disableGutters sx={{ py: 0.25 }}>
                            <ListItemText primary={`• ${d}`} primaryTypographyProps={{ variant: 'body2' }} />
                          </ListItem>
                        ))}
                      </List>
                      <Box sx={{ mt: 1.5 }}>
                        <Button
                          size="small"
                          endIcon={<OpenInNew fontSize="small" />}
                          href={art.officialCitation.url}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {art.officialCitation.title}
                        </Button>
                      </Box>
                    </CardContent>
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
            <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 2 }}>
              <VerifiedUser color="primary" />
              <Typography variant="h6">Official Source Verification</Typography>
            </Stack>
            <Grid container spacing={2} sx={{ mb: 3 }}>
              {sources.map((s) => (
                <Grid size={{ xs: 12, md: 4 }} key={s.sourceUrl}>
                  <Card variant="outlined" sx={{ p: 2 }}>
                    <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
                      <Typography fontWeight={700}>{s.sourceName}</Typography>
                      <Chip size="small" label={s.status} color={s.status === 'healthy' ? 'success' : 'warning'} />
                    </Stack>
                    <Typography variant="caption" color="text.secondary" display="block">
                      {s.sourceUrl}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" display="block">
                      Last Checked: {new Date(s.lastCheckedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST
                    </Typography>
                  </Card>
                </Grid>
              ))}
            </Grid>

            <Typography variant="subtitle1" fontWeight={700} gutterBottom>
              Monitored TTD Services ({services.length})
            </Typography>
            <Grid container spacing={1.5}>
              {services.map((svc) => (
                <Grid size={{ xs: 12, md: 6 }} key={svc.id}>
                  <Card variant="outlined" sx={{ p: 1.5 }}>
                    <Stack direction="row" justifyContent="space-between" alignItems="center">
                      <Box>
                        <Typography variant="subtitle2" fontWeight={700}>
                          {svc.name}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {svc.typicalReleasePattern}
                        </Typography>
                      </Box>
                      <Switch
                        checked={svc.enabled}
                        onChange={(e) => onToggleService(svc.id, e.target.checked)}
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
  );
};
