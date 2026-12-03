#import <UIKit/UIKit.h>
#import <NativeScript/NativeScript.h>
#import "CortexOtaBootstrapper.h"

#ifdef DEBUG
#include <notify.h>
#include <TKLiveSync/TKLiveSync.h>
#define CORTEX_OTA_NOTIFICATION(name)                                           \
    [[NSString stringWithFormat:@"%@:NativeScript.Debug.%s",                    \
        [[NSBundle mainBundle] bundleIdentifier], name] UTF8String]
#endif

extern char startOfMetadataSection __asm("section$start$__DATA$__TNSMetadata");
NativeScript *nativescript;

int main(int argc, char *argv[]) {
    @autoreleasepool {
        NSString *baseDir = [CortexOtaBootstrapper selectBaseDir];

#ifdef DEBUG
        int refreshRequestSubscription;
        notify_register_dispatch(
            CORTEX_OTA_NOTIFICATION("RefreshRequest"),
            &refreshRequestSubscription,
            dispatch_get_main_queue(),
            ^(int token) {
                (void)token;
                notify_post(CORTEX_OTA_NOTIFICATION("AppRefreshStarted"));
                bool success = [nativescript liveSync];
                if (success) {
                    notify_post(CORTEX_OTA_NOTIFICATION("AppRefreshSucceeded"));
                } else {
                    NSLog(@"__onLiveSync call failed");
                    notify_post(CORTEX_OTA_NOTIFICATION("AppRefreshFailed"));
                }
            });

        TNSInitializeLiveSync();
        if (getenv("TNSBaseDir")) {
            baseDir = @(getenv("TNSBaseDir"));
        }
#endif

        void *metadataPtr = &startOfMetadataSection;

        bool isDebug =
#ifdef DEBUG
            true;
#else
            false;
#endif

        Config *config = [[Config alloc] init];
        config.IsDebug = isDebug;
        config.LogToSystemConsole = isDebug;
        config.MetadataPtr = metadataPtr;
        config.BaseDir = baseDir;
        config.ArgumentsCount = argc;
        config.Arguments = argv;

        nativescript = [[NativeScript alloc] initWithConfig:config];
        [nativescript runMainApplication];

        return 0;
    }
}
