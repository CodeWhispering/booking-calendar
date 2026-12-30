import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, ApiError, getKey, setKey, type Config, type Draft } from './api';
import { Calendar } from './pages/Calendar';
import { Find } from './pages/Find';
import { Spaces } from './pages/Spaces';
import { SPACE_COLORS } from './time';

const NAV = [
  ['agenda', 'Agenda'],
  ['buscar', 'Encontrar horário'],
  ['espacos', 'Espaços'],
] as const;

/** Cor fixa por espaço (pelo id), para o mesmo espaço ter a mesma cor em todas as telas. */
const colorOf = (id: number) => SPACE_COLORS[(id - 1) % SPACE_COLORS.length];

function useHash() {
  const read = () => window.location.hash.replace(/^#\/?/, '') || 'agenda';
  const [h, setH] = useState(read);
  useEffect(() => {
    const on = () => setH(read());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return h;
}

export function App() {
  const page = useHash();
  const [config, setConfig] = useState<Config | null>(null);
  const [needKey, setNeedKey] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);
  const [keyInput, setKeyInput] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const clearDraft = useCallback(() => setDraft(null), []);

  const boot = () =>
    api<Config>('/config').then(
      (c) => {
        setConfig(c);
        setNeedKey(false);
        setBootError(null);
      },
      (e: ApiError) => {
        setBootError(e.message);
        if (e.status === 401) setNeedKey(true);
      },
    );
  useEffect(() => {
    boot();
  }, []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  if (needKey) {
    const submit = (e: FormEvent) => {
      e.preventDefault();
      setKey(keyInput.trim());
      boot();
    };
    return (
      <form className="keybox" onSubmit={submit}>
        <label>
          Chave de acesso
          <input type="password" value={keyInput} onChange={(e) => setKeyInput(e.target.value)} autoFocus />
        </label>
        {bootError && getKey() && <p className="error">{bootError}</p>}
        <button className="btn">Entrar</button>
      </form>
    );
  }
  if (!config) return bootError ? <p className="error pad">{bootError}</p> : <p className="muted pad">Carregando…</p>;
  const today = config.now.date;
  const pick = (d: Draft) => {
    setDraft(d);
    window.location.hash = '#/agenda';
  };
  return (
    <div className="layout">
      <header className="top">
        <p className="brand">
          <span className="brand__mark" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
          </span>
          reserva de espaços
        </p>
        <nav aria-label="Seções">
          {NAV.map(([key, label]) => (
            <a key={key} href={`#/${key}`} aria-current={page === key ? 'page' : undefined}>
              {label}
            </a>
          ))}
        </nav>
      </header>
      <main className="main">
        {config.demo && <p className="demo">Dados de demonstração: espaços, nomes e reservas foram inventados pelo script de demonstração. Conflitos, intervalos e check-in seguem as regras reais.</p>}
        {page === 'buscar' ? <Find today={today} onPick={pick} /> : page === 'espacos' ? <Spaces today={today} colorOf={colorOf} onToast={setToast} /> : <Calendar today={today} colorOf={colorOf} onToast={setToast} draft={draft} clearDraft={clearDraft} />}
      </main>
      {toast && (
        <p className="toast" role="status">
          {toast}
        </p>
      )}
    </div>
  );
}
