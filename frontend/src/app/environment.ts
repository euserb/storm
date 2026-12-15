import {InjectionToken} from "@angular/core";

export interface Environment {
  baseApiPath: string;
  /** Storm version, "dev" for local builds */
  version?: string;
  /** True when the server requires an API key (STORM_API_KEY) */
  authRequired?: boolean;
  /** Shared iCloud link of the Add to Storm shortcut, empty when not configured */
  shortcutLink?: string;
}

export const ENVIRONMENT = new InjectionToken<Environment>('app.environment');
