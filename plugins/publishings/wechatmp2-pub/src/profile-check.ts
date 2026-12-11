import { main as sharedMain } from '@gobing-ai/wechatmp-pub/profile-check';

export { sharedMain as main };

if (import.meta.main) {
    process.exit(await sharedMain());
}
