/** What an API call throws for input it cannot take: `Atlas <call>: <what is wrong>`, as the plugin's author reads it. */
export const apiError = (call: string, what: string): Error => new Error(`Atlas ${call}: ${what}`);
