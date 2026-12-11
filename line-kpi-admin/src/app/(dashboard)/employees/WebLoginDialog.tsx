'use client';

import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { adminUsersApi } from '@/lib/api';
import type { AdminUser, Employee, PermissionGroup } from '@/types/api';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const labelCls = 'text-[10px] font-bold text-on-surface-variant uppercase tracking-wider';

/**
 * The employee's web login (plan 043): a Gmail that signs in with Google and sees only this
 * employee's LINE groups. Saving makes the login on first use; a blank email turns Google sign-in off.
 */
export function WebLoginDialog({
  employee,
  login,
  groups,
  onClose,
  onSaved,
}: {
  employee: Employee | null;
  login: AdminUser | undefined;
  groups: PermissionGroup[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [email, setEmail] = useState('');
  const [groupId, setGroupId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!employee) return;
    setEmail(login?.email ?? '');
    const g = login?.groupId;
    setGroupId(g ? (typeof g === 'object' ? g._id : g) : (groups[0]?._id ?? ''));
    setError('');
  }, [employee, login, groups]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!employee) return;
    setSaving(true);
    setError('');
    try {
      await adminUsersApi.forEmployee(employee._id, { email: email.trim(), groupId: groupId || undefined });
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'บันทึกไม่สำเร็จ');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={!!employee} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="rounded-3xl">
        <DialogHeader>
          <DialogTitle className="font-headline">เข้าเว็บด้วย Gmail — {employee?.name}</DialogTitle>
        </DialogHeader>
        <form onSubmit={save} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="weblogin-email" className={labelCls}>Gmail</Label>
            <Input
              id="weblogin-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@gmail.com — เว้นว่าง = ปิดการเข้าด้วย Google"
              className="rounded-xl"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="weblogin-group" className={labelCls}>กลุ่มสิทธิ์ (เมนูที่เห็น)</Label>
            <select
              id="weblogin-group"
              value={groupId}
              onChange={(e) => setGroupId(e.target.value)}
              className="w-full rounded-xl bg-surface-container-lowest border border-surface-container-high/30 px-3 py-2 text-sm text-on-surface"
            >
              <option value="">— ไม่มีกลุ่มสิทธิ์ —</option>
              {groups.map((g) => <option key={g._id} value={g._id}>{g.name}</option>)}
            </select>
          </div>
          <div className="text-xs text-on-surface-variant space-y-1">
            <p>• เห็นแชทเฉพาะ {employee?.assignedGroupIds.length ?? 0} กลุ่มที่พนักงานคนนี้ดูแล</p>
            <p>• {login ? `บัญชีเว็บ: ${login.username}` : 'ยังไม่มีบัญชีเว็บ — บันทึกแล้วจะสร้างให้ (เข้าด้วย Google เท่านั้น)'}</p>
            <p>• อย่าลืมเพิ่ม Gmail นี้เป็น Test user ใน Google Cloud ด้วย</p>
          </div>
          {error && <p className="text-sm text-red-500">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose} className="rounded-xl">ยกเลิก</Button>
            <Button type="submit" disabled={saving || (!login && !email.trim())} className="bg-primary text-on-primary rounded-xl font-bold">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : 'บันทึก'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
