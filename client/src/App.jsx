import { useEffect, useState, useCallback } from 'react';
import { ConversationSidebar } from './components/ConversationSidebar';
import { ChatWindow } from './components/ChatWindow';
import { NewConversationModal } from './components/NewConversationModal';
import { api } from './lib/api';

export default function App() {
  const [conversations, setConversations] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [activeConversation, setActiveConversation] = useState(null);
  const [loadingList, setLoadingList] = useState(true);
  const [showNewModal, setShowNewModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  const refreshList = useCallback(async () => {
    try {
      const data = await api.listConversations();
      setConversations(data.conversations || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    refreshList();
  }, [refreshList]);

  const loadConversation = useCallback(async (id) => {
    try {
      const data = await api.getConversation(id);
      setActiveConversation(data.conversation);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    if (activeId) loadConversation(activeId);
  }, [activeId, loadConversation]);

  async function handleSelect(id) {
    setActiveId(id);
  }

  async function handleCreate(customer, firstMessage) {
    setCreating(true);
    setError('');
    try {
      const { conversation } = await api.createConversation(customer);
      await api.sendMessage(conversation.id, firstMessage);
      setShowNewModal(false);
      await refreshList();
      setActiveId(conversation.id);
      await loadConversation(conversation.id);
    } finally {
      setCreating(false);
    }
  }

  async function handleSend(text) {
    if (!activeId) return;
    setSending(true);
    setError('');
    try {
      await api.sendMessage(activeId, text);
      await loadConversation(activeId);
      await refreshList();
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-canvas font-body">
      <ConversationSidebar
        conversations={conversations}
        activeId={activeId}
        onSelect={handleSelect}
        onNew={() => setShowNewModal(true)}
        loading={loadingList}
      />
      <main className="flex flex-1 flex-col">
        {error && (
          <div className="border-b border-line bg-urgent-soft px-6 py-2 text-xs text-urgent">
            {error}
          </div>
        )}
        <ChatWindow conversation={activeConversation} onSend={handleSend} sending={sending} />
      </main>

      {showNewModal && (
        <NewConversationModal
          onClose={() => setShowNewModal(false)}
          onCreate={handleCreate}
          submitting={creating}
        />
      )}
    </div>
  );
}
