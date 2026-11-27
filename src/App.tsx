import { useActivity } from './hooks/useActivity';
import { useAppUpdate } from './hooks/useAppUpdate';
import { useTheme } from './hooks/useTheme';
import { Dashboard } from './components/Dashboard';
import { NotionConnect } from './components/NotionConnect';

export default function App() {
  const controller = useActivity();
  const { theme, toggle } = useTheme();
  useAppUpdate();
  if (!controller.connected || !controller.data) return <NotionConnect onConnect={controller.connect} progress={controller.loading} loadError={controller.error} />;
  return <Dashboard controller={controller} theme={theme} onToggleTheme={toggle} />;
}
