'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { CopyEditor } from '@/components/copy/CopyEditor';

export default function CopyEditorPage() {
  const { id } = useParams<{ id: string }>();
  const [name, setName] = useState('');
  useEffect(() => {
    fetch(`/api/projects/${id}`).then((r) => r.json()).then((j) => setName(j.project?.businessName ?? j.businessName ?? '')).catch(() => {});
  }, [id]);
  return <CopyEditor projectId={id} projectName={name} />;
}
