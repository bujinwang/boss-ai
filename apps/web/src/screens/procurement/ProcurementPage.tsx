import { useState } from 'react';
import { ShoppingBasket } from 'lucide-react';
import { useSession } from '../../auth/session';
import { useActiveMembership, useAppStore } from '../../store/appStore';
import { EmptyState, PageHeader, Segmented } from '../../components/ui';
import { InventoryTab } from './InventoryTab';
import { PurchaseOrdersTab } from './PurchaseOrdersTab';
import { PayablesTab } from './PayablesTab';
import { SuppliersTab } from './SuppliersTab';

type Tab = 'inventory' | 'orders' | 'payables' | 'suppliers';

const TABS: { value: Tab; label: string }[] = [
  { value: 'inventory', label: '库存' },
  { value: 'orders', label: '采购单' },
  { value: 'payables', label: '应付' },
  { value: 'suppliers', label: '供应商' },
];

export function ProcurementPage() {
  const session = useSession();
  const membership = useActiveMembership(session);
  const storeId = useAppStore((state) => state.activeStoreId);
  const orgId = useAppStore((state) => state.activeOrgId);
  const [tab, setTab] = useState<Tab>('inventory');

  const canManage =
    membership?.role === 'owner' || membership?.role === 'manager';

  return (
    <div>
      <PageHeader
        eyebrow="进货与库存"
        title="库存采购"
        subtitle="商品库存、盘点、采购单、应付账款与供应商。"
      />
      <Segmented
        options={TABS}
        value={tab}
        onChange={setTab}
        className="mb-4"
      />

      {!storeId || !orgId ? (
        <EmptyState
          icon={<ShoppingBasket size={20} />}
          title="还没有选择门店"
          hint="请先在门店页选择要管理的门店，再查看库存与采购。"
        />
      ) : tab === 'inventory' ? (
        <InventoryTab storeId={storeId} canManage={canManage} />
      ) : tab === 'orders' ? (
        <PurchaseOrdersTab storeId={storeId} orgId={orgId} canManage={canManage} />
      ) : tab === 'payables' ? (
        <PayablesTab storeId={storeId} canManage={canManage} />
      ) : (
        <SuppliersTab orgId={orgId} canManage={canManage} />
      )}
    </div>
  );
}
