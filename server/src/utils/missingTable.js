// True when a database error means "this table does not exist yet", i.e. migration 011 (notifications and email) has not been run.
// The app keeps working without it: notifications are skipped and the email screens say what to run.
export const missingTable = (error) => /notifications|notification_preferences|email_jobs|PGRST205|42P01|does not exist|schema cache/i.test(`${error?.code} ${error?.message}`);
