'use client';

import { useEffect, useState } from 'react';
import { Info } from 'lucide-react';
import { authApi } from '@/lib/api';
import type { UserInfo } from '@/types/api';

/**
 * Plan 043: a login that sees no LINE group gets told why, instead of empty pages.
 * Not linked to a LINE employee → ask an admin to link it. Linked but no groups yet → how groups get added.
 */
export function GroupAccessBanner() {
  const [me, setMe] = useState<UserInfo | null>(null);

  useEffect(() => {
    authApi.me().then(setMe).catch(() => {});
  }, []);

  if (!me || me.groupAccess !== 'none') return null;

  return (
    <div className="mx-4 md:mx-6 mt-4 flex items-start gap-3 rounded-xl border border-amber-300/60 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-900/20 dark:text-amber-200 dark:border-amber-700/50">
      <Info className="w-5 h-5 flex-shrink-0 mt-0.5" />
      {me.employeeName ? (
        <p>
          บัญชีนี้ผูกกับพนักงาน <strong>{me.employeeName}</strong> แล้ว แต่ยังไม่มีกลุ่ม LINE ที่ดูแล จึงยังไม่เห็นแชทของกลุ่มใด —
          กลุ่มจะเพิ่มให้เองเมื่อคุณพิมพ์ในกลุ่ม LINE หรือให้แอดมินเพิ่มกลุ่มในหน้า &quot;พนักงาน&quot;
        </p>
      ) : (
        <p>
          บัญชีนี้ยังไม่ได้ผูกกับพนักงานใน LINE จึงยังไม่เห็นแชทของกลุ่มใด —
          ติดต่อแอดมินให้ผูกบัญชีของคุณกับชื่อ LINE ของคุณในหน้า &quot;ผู้ใช้งาน&quot;
        </p>
      )}
    </div>
  );
}
