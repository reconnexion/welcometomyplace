import { AppSettingsService } from '@activitypods/agent';
import type { ServiceSchema } from 'moleculer';

// The name of the app may be changed in data/settings.json (e.g. "Mutual Aid" for the English version)
const AppSettings: ServiceSchema = {
  name: 'app-settings',
  mixins: [AppSettingsService]
};

export default AppSettings;
