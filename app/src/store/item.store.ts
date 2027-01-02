import { create } from 'zustand';
import { invalidateSeamlessSearchCache } from '../hooks/useSeamlessPagedQuery';
import {
  InventorySummaryStats,
  Item,
  ItemCategory,
  ItemFilter,
  ItemInput,
  ItemUnit,
  StockAdjustmentInput,
  UnitConversion,
} from '../types/item';

interface ItemState {
  items: Item[];
  selectedItem: Item | null;
  lastCreatedItem: Item | null;
  stats: InventorySummaryStats | null;
  categories: ItemCategory[];
  units: ItemUnit[];
  unitConversions: UnitConversion[];
  filter: ItemFilter;
  isAddEditModalOpen: boolean;
  editingItem: Item | null;
  isAdjustStockModalOpen: boolean;
  adjustingItem: Item | null;
  isLoading: boolean;
  error: string | null;

  loadItems: () => Promise<void>;
  fetchItems: () => Promise<void>;
  selectItem: (item: Item | null) => void;
  loadStats: () => Promise<void>;
  fetchSummaryStats: () => Promise<void>;
  loadCategories: () => Promise<void>;
  fetchCategories: () => Promise<void>;
  loadUnits: () => Promise<void>;
  fetchUnits: () => Promise<void>;
  loadUnitConversions: () => Promise<void>;
  fetchUnitConversions: () => Promise<void>;
  createUnit: (data: { unit_name: string; short_name: string }) => Promise<any>;
  createCategory: (data: { category_name: string; category_description?: string }) => Promise<any>;
  setFilter: (filter: Partial<ItemFilter>) => void;
  openCreateModal: (initialData?: Partial<ItemInput>) => void;
  openEditModal: (item: Item) => void;
  closeModal: () => void;
  openAdjustStockModal: (item: Item) => void;
  closeAdjustStockModal: () => void;
  saveItem: (data: ItemInput) => Promise<boolean>;
  archiveItem: (id: number) => Promise<boolean>;
  adjustStock: (data: StockAdjustmentInput) => Promise<boolean>;
  getItemHistory: (itemId: number, itemName?: string) => Promise<any[]>;
}

let itemReqSeq = 0;
const getItemWorkspaceEpoch = (): number => Number((globalThis as any).__BGS_WORKSPACE_EPOCH__ || 0);

export const useItemStore = create<ItemState>((set, get) => ({
  items: [],
  selectedItem: null,
  lastCreatedItem: null,
  stats: null,
  categories: [],
  units: [],
  unitConversions: [],
  filter: { search: '', type: 0, category_id: 0, low_stock: false },
  isAddEditModalOpen: false,
  editingItem: null,
  isAdjustStockModalOpen: false,
  adjustingItem: null,
  isLoading: false,
  error: null,

  loadItems: async () => {
    const reqId = ++itemReqSeq;
    const epochAtStart = getItemWorkspaceEpoch();
    set({ isLoading: true, error: null });
    try {
      const rawItems = await window.api.listItems(get().filter);
      if (reqId !== itemReqSeq || epochAtStart !== getItemWorkspaceEpoch()) return;
      const items = (rawItems || []).map((i: any) => ({
        ...i,
        id: i.item_id ?? i.id,
      }));
      const currentSelected = get().selectedItem;
      let newSelected = items.length > 0 ? items[0] : null;

      if (currentSelected) {
        const found = items.find((i: any) => i.item_id === currentSelected.item_id || i.id === currentSelected.id);
        if (found) newSelected = found;
      }

      set({ items, selectedItem: newSelected, isLoading: false });
    } catch (err: any) {
      if (reqId !== itemReqSeq || epochAtStart !== getItemWorkspaceEpoch()) return;
      console.error('[ItemStore] loadItems error:', err);
      set({ isLoading: false, error: err.message || 'Failed to load items' });
    }
  },

  fetchItems: async () => {
    await get().loadItems();
  },

  selectItem: (item) => {
    set({ selectedItem: item });
  },

  loadStats: async () => {
    try {
      const stats = await window.api.getItemStats();
      set({ stats });
    } catch (err) {
      console.error('[ItemStore] loadStats error:', err);
    }
  },

  fetchSummaryStats: async () => {
    await get().loadStats();
  },

  loadCategories: async () => {
    try {
      const raw = await window.api.listCategories();
      const categories = (raw || []).map((c: any) => ({
        ...c,
        id: c.category_id,
      }));
      set({ categories });
    } catch (err) {
      console.error('[ItemStore] loadCategories error:', err);
    }
  },

  fetchCategories: async () => {
    await get().loadCategories();
  },

  loadUnits: async () => {
    try {
      const raw = await window.api.listUnits();
      const units = (raw || []).map((u: any) => ({
        ...u,
        id: u.unit_id,
        short_name: u.unit_short_name,
      }));
      set({ units });
    } catch (err) {
      console.error('[ItemStore] loadUnits error:', err);
    }
  },

  fetchUnits: async () => {
    await get().loadUnits();
  },

  loadUnitConversions: async () => {
    try {
      const unitConversions = await window.api.listUnitConversions();
      set({ unitConversions: unitConversions || [] });
    } catch (err) {
      console.error('[ItemStore] loadUnitConversions error:', err);
    }
  },

  fetchUnitConversions: async () => {
    await get().loadUnitConversions();
  },

  createUnit: async (data: { unit_name: string; short_name: string }) => {
    try {
      const res = await window.api.createUnit({ name: data.unit_name, short_name: data.short_name });
      await get().loadUnits();
      return res;
    } catch (err) {
      console.error('[ItemStore] createUnit error:', err);
      return null;
    }
  },

  createCategory: async (data: { category_name: string; category_description?: string }) => {
    try {
      const res = await window.api.createCategory(data.category_name, data.category_description);
      await get().loadCategories();
      return res;
    } catch (err) {
      console.error('[ItemStore] createCategory error:', err);
      return null;
    }
  },

  setFilter: (newFilter) => {
    set((state) => ({ filter: { ...state.filter, ...newFilter } }));
    get().loadItems();
  },

  openCreateModal: (initialData?: Partial<ItemInput>) => {
    set({
      isAddEditModalOpen: true,
      editingItem: initialData ? ({ item_name: initialData.item_name || '' } as any) : null,
    });
  },

  openEditModal: (item) => {
    set({ isAddEditModalOpen: true, editingItem: item });
  },

  closeModal: () => {
    set({ isAddEditModalOpen: false, editingItem: null });
  },

  openAdjustStockModal: (item) => {
    set({ isAdjustStockModalOpen: true, adjustingItem: item });
  },

  closeAdjustStockModal: () => {
    set({ isAdjustStockModalOpen: false, adjustingItem: null });
  },

  saveItem: async (data) => {
    set({ isLoading: true, error: null });
    try {
      const editing = get().editingItem;
      let res;
      if (editing && (editing.item_id || editing.id)) {
        res = await window.api.updateItem(editing.item_id || editing.id!, data);
      } else {
        res = await window.api.createItem(data);
      }

      if (res.success && res.item) {
        invalidateSeamlessSearchCache('items');
        const isNewCreate = !(editing && (editing.item_id || editing.id));
        const normalizedItem = { ...res.item, id: res.item.item_id ?? res.item.id };
        set({ selectedItem: normalizedItem });
        await get().loadItems();
        await get().loadStats();
        set({
          isAddEditModalOpen: false,
          editingItem: null,
          selectedItem: normalizedItem,
          lastCreatedItem: isNewCreate ? normalizedItem : get().lastCreatedItem,
          isLoading: false,
        });
        return true;
      } else {
        set({ error: res.error || 'Failed to save item', isLoading: false });
        return false;
      }
    } catch (err: any) {
      console.error('[ItemStore] saveItem error:', err);
      set({ error: err.message || 'Error saving item', isLoading: false });
      return false;
    }
  },

  archiveItem: async (id) => {
    set({ isLoading: true, error: null });
    try {
      const res = await window.api.archiveItem(id);
      if (res.success) {
        invalidateSeamlessSearchCache('items');
        await get().loadItems();
        await get().loadStats();
        set({ isLoading: false });
        return true;
      } else {
        set({ error: res.error || 'Failed to archive item', isLoading: false });
        return false;
      }
    } catch (err: any) {
      console.error('[ItemStore] archiveItem error:', err);
      set({ error: err.message || 'Error archiving item', isLoading: false });
      return false;
    }
  },

  adjustStock: async (data) => {
    set({ isLoading: true, error: null });
    try {
      const res = await window.api.adjustStock(data);
      if (res.success && res.item) {
        invalidateSeamlessSearchCache('items');
        await get().loadItems();
        await get().loadStats();
        set({ isAdjustStockModalOpen: false, adjustingItem: null, selectedItem: res.item, isLoading: false });
        return true;
      } else {
        set({ error: res.error || 'Failed to adjust stock', isLoading: false });
        return false;
      }
    } catch (err: any) {
      console.error('[ItemStore] adjustStock error:', err);
      set({ error: err.message || 'Error adjusting stock', isLoading: false });
      return false;
    }
  },

  getItemHistory: async (itemId, itemName) => {
    try {
      const history = await window.api.getItemHistory(itemId, itemName);
      return history || [];
    } catch (err: any) {
      console.error('[ItemStore] getItemHistory error:', err);
      return [];
    }
  },
}));
