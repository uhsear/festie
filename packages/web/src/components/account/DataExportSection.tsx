import { useState } from 'react';
import { exportErrorMessage } from '@festie/shared/services/account';
import { DATA_COPY } from '@festie/shared/constants';
import { useToast } from '../../lib/toastContext';
import { downloadExport } from '../../lib/downloadExport';
import Button from '../ui/Button';
import { Download } from 'lucide-react';
import { Card } from '../ui/Card';
import SectionTitle from './SectionTitle';
import { useOfflineControl } from './useOfflineControl';

export default function DataExportSection() {
  const { toast } = useToast();
  const offline = useOfflineControl();
  const [exporting, setExporting] = useState(false);

  const handleExport = async () => {
    setExporting(true);
    try {
      await downloadExport();
      toast(DATA_COPY.done, 'success');
    } catch (err) {
      toast(exportErrorMessage(err), 'error');
    } finally {
      setExporting(false);
    }
  };

  return (
    <Card variant="section" className="space-y-3">
      <SectionTitle icon={Download}>{DATA_COPY.title}</SectionTitle>

      <p className="text-sm text-text-muted">{DATA_COPY.hint}</p>

      <Button
        variant="secondary"
        fullWidth
        isLoading={exporting}
        {...offline()}
        onClick={handleExport}
        className="min-h-[44px]"
      >
        {DATA_COPY.button}
      </Button>
    </Card>
  );
}
