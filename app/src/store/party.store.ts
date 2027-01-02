import { create } from 'zustand';
import { invalidateSeamlessSearchCache } from '../hooks/useSeamlessPagedQuery';
import { Party, PartyFilter, PartyGroup, PartyInput, PartySummaryStats } from '../types/party';

interface PartyState {
  parties: Party[];
  selectedParty: Party | null;
  lastCreatedParty: Party | null;
  stats: PartySummaryStats | null;
  groups: PartyGroup[];
  filter: PartyFilter;
  balanceFilter: 'all' | 'receivable' | 'payable';
  isAddEditModalOpen: boolean;
  editingParty: Party | null;
  isLoading: boolean;
  error: string | null;

  loadParties: () => Promise<void>;
  selectParty: (party: Party | null) => void;
  loadStats: () => Promise<void>;
  loadGroups: () => Promise<void>;
  setFilter: (filter: Partial<PartyFilter>) => void;
  setBalanceFilter: (filter: 'all' | 'receivable' | 'payable') => void;
  openCreateModal: () => void;
  openEditModal: (party: Party) => void;
  closeModal: () => void;
  saveParty: (data: PartyInput) => Promise<boolean>;
  archiveParty: (id: number) => Promise<boolean>;
}

let partyReqSeq = 0;
const getPartyWorkspaceEpoch = (): number => Number((globalThis as any).__BGS_WORKSPACE_EPOCH__ || 0);

export const usePartyStore = create<PartyState>((set, get) => ({
  parties: [],
  selectedParty: null,
  lastCreatedParty: null,
  stats: null,
  groups: [],
  filter: { search: '', type: 0, group_id: 0 },
  balanceFilter: 'all',
  isAddEditModalOpen: false,
  editingParty: null,
  isLoading: false,
  error: null,

  loadParties: async () => {
    const reqId = ++partyReqSeq;
    const epochAtStart = getPartyWorkspaceEpoch();
    set({ isLoading: true, error: null });
    try {
      const parties = await window.api.listParties(get().filter);
      if (reqId !== partyReqSeq || epochAtStart !== getPartyWorkspaceEpoch()) return;
      const currentSelected = get().selectedParty;
      let newSelected = parties.length > 0 ? parties[0] : null;

      if (currentSelected) {
        const found = parties.find((p) => p.name_id === currentSelected.name_id);
        if (found) newSelected = found;
      }

      set({ parties, selectedParty: newSelected, isLoading: false });
    } catch (err: any) {
      if (reqId !== partyReqSeq || epochAtStart !== getPartyWorkspaceEpoch()) return;
      console.error('[PartyStore] loadParties error:', err);
      set({ isLoading: false, error: err.message || 'Failed to load parties' });
    }
  },

  selectParty: (party) => {
    set({ selectedParty: party });
  },

  loadStats: async () => {
    const epochAtStart = getPartyWorkspaceEpoch();
    try {
      const stats = await window.api.getPartyStats();
      if (epochAtStart !== getPartyWorkspaceEpoch()) return;
      set({ stats });
    } catch (err) {
      if (epochAtStart !== getPartyWorkspaceEpoch()) return;
      console.error('[PartyStore] loadStats error:', err);
    }
  },

  loadGroups: async () => {
    try {
      const groups = await window.api.listPartyGroups();
      set({ groups });
    } catch (err) {
      console.error('[PartyStore] loadGroups error:', err);
    }
  },

  setFilter: (newFilter) => {
    set((state) => ({ filter: { ...state.filter, ...newFilter } }));
    get().loadParties();
  },

  setBalanceFilter: (balanceFilter) => {
    set({ balanceFilter });
  },

  openCreateModal: () => {
    set({ isAddEditModalOpen: true, editingParty: null });
  },

  openEditModal: (party) => {
    set({ isAddEditModalOpen: true, editingParty: party });
  },

  closeModal: () => {
    set({ isAddEditModalOpen: false, editingParty: null });
  },

  saveParty: async (data) => {
    set({ isLoading: true, error: null });
    try {
      const editing = get().editingParty;
      let res;
      if (editing && editing.name_id) {
        res = await window.api.updateParty(editing.name_id, data);
      } else {
        res = await window.api.createParty(data);
      }

      if (res.success && res.party) {
        invalidateSeamlessSearchCache('parties');
        const isNewCreate = !(editing && editing.name_id);
        set({ selectedParty: res.party });
        await get().loadParties();
        await get().loadStats();
        set({
          isAddEditModalOpen: false,
          editingParty: null,
          selectedParty: res.party,
          lastCreatedParty: isNewCreate ? res.party : get().lastCreatedParty,
          isLoading: false,
        });
        return true;
      } else {
        set({ error: res.error || 'Failed to save party', isLoading: false });
        return false;
      }
    } catch (err: any) {
      console.error('[PartyStore] saveParty error:', err);
      set({ error: err.message || 'Error saving party', isLoading: false });
      return false;
    }
  },

  archiveParty: async (id) => {
    set({ isLoading: true, error: null });
    try {
      const res = await window.api.archiveParty(id);
      if (res.success) {
        invalidateSeamlessSearchCache('parties');
        await get().loadParties();
        await get().loadStats();
        set({ isLoading: false });
        return true;
      } else {
        set({ error: res.error || 'Failed to archive party', isLoading: false });
        return false;
      }
    } catch (err: any) {
      console.error('[PartyStore] archiveParty error:', err);
      set({ error: err.message || 'Error archiving party', isLoading: false });
      return false;
    }
  },
}));
