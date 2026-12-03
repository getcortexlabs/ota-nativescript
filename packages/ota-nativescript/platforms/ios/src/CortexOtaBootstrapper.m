#import "CortexOtaBootstrapper.h"

static NSString *const kCortexOtaRootDirName = @"com.getcortexlabs.ota";
static NSString *const kCortexOtaStateFileName = @"state.json";
static NSString *const kCortexOtaReleasesDirName = @"releases";
static NSString *const kCortexOtaStagingDirName = @"staging";

static NSDictionary<NSString *, id> *gCurrentBootInfo = nil;
static NSMutableDictionary<NSString *, id> *gLoadedState = nil;

@implementation CortexOtaBootstrapper

+ (NSString *)isoNowUtc {
    static NSISO8601DateFormatter *formatter = nil;
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{
        formatter = [[NSISO8601DateFormatter alloc] init];
        formatter.formatOptions = NSISO8601DateFormatWithInternetDateTime;
        formatter.timeZone = [NSTimeZone timeZoneWithAbbreviation:@"UTC"];
    });
    return [formatter stringFromDate:[NSDate date]];
}

+ (BOOL)isSafeReleaseId:(id)value {
    if (![value isKindOfClass:[NSString class]]) {
        return NO;
    }
    NSString *str = (NSString *)value;
    if (str.length == 0 || str.length > 128) {
        return NO;
    }
    NSCharacterSet *allowed = [NSCharacterSet characterSetWithCharactersInString:
        @"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789._-"];
    if ([[str stringByTrimmingCharactersInSet:allowed] length] > 0) {
        return NO;
    }
    if ([str hasPrefix:@"."]) {
        return NO;
    }
    return YES;
}

+ (NSString *)otaRootPath {
    NSArray<NSString *> *paths = NSSearchPathForDirectoriesInDomains(
        NSApplicationSupportDirectory, NSUserDomainMask, YES);
    NSString *appSupport = paths.firstObject ?: NSTemporaryDirectory();
    NSString *otaRoot = [appSupport stringByAppendingPathComponent:kCortexOtaRootDirName];

    NSFileManager *fm = [NSFileManager defaultManager];
    NSError *dirError = nil;
    if (![fm fileExistsAtPath:otaRoot]) {
        [fm createDirectoryAtPath:otaRoot
      withIntermediateDirectories:YES
                       attributes:nil
                            error:&dirError];
        if (dirError != nil) {
            NSLog(@"[CortexOta] Failed to create OTA root directory: %@", dirError);
        }
    }

    NSURL *rootUrl = [NSURL fileURLWithPath:otaRoot isDirectory:YES];
    NSError *backupError = nil;
    BOOL excluded = [rootUrl setResourceValue:@YES
                                       forKey:NSURLIsExcludedFromBackupKey
                                        error:&backupError];
    if (!excluded && backupError != nil) {
        NSLog(@"[CortexOta] Failed to exclude OTA root from iCloud backup: %@", backupError);
    }

    return otaRoot;
}

+ (NSString *)embeddedAppPath {
    NSString *resourcePath = [[NSBundle mainBundle] resourcePath];
    if (resourcePath.length == 0) {
        return @"";
    }
    return [resourcePath stringByAppendingPathComponent:@"app"];
}

+ (NSString *)stateFilePath {
    return [[self otaRootPath] stringByAppendingPathComponent:kCortexOtaStateFileName];
}

+ (NSString *)releaseBaseDirForId:(NSString *)releaseId {
    return [[[self otaRootPath] stringByAppendingPathComponent:kCortexOtaReleasesDirName]
        stringByAppendingPathComponent:releaseId];
}

+ (NSString *)getEmbeddedConfigJson {
    NSDictionary *info = [[NSBundle mainBundle] infoDictionary];
    id encoded = info[@"CortexOtaConfigBase64"];
    if ([encoded isKindOfClass:[NSString class]] && [(NSString *)encoded length] > 0) {
        NSData *decoded = [[NSData alloc] initWithBase64EncodedString:(NSString *)encoded options:0];
        if (decoded != nil) {
            NSString *str = [[NSString alloc] initWithData:decoded encoding:NSUTF8StringEncoding];
            if (str != nil && str.length > 0) {
                return str;
            }
        }
    }
    NSString *path = [[NSBundle mainBundle] pathForResource:@"CortexOtaConfig" ofType:@"json"];
    if (path == nil) {
        return @"";
    }
    NSString *content = [NSString stringWithContentsOfFile:path encoding:NSUTF8StringEncoding error:nil];
    return content ?: @"";
}

+ (NSDictionary<NSString *, id> *)embeddedConfigDictionary {
    NSString *raw = [self getEmbeddedConfigJson];
    if (raw.length == 0) {
        return nil;
    }
    NSData *data = [raw dataUsingEncoding:NSUTF8StringEncoding];
    if (data == nil) {
        return nil;
    }
    id parsed = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
    return [parsed isKindOfClass:[NSDictionary class]] ? (NSDictionary *)parsed : nil;
}

+ (BOOL)isValidReleaseOnDisk:(NSString *)releaseId {
    if (![self isSafeReleaseId:releaseId]) {
        return NO;
    }
    NSFileManager *fm = [NSFileManager defaultManager];
    NSString *baseDir = [self releaseBaseDirForId:releaseId];
    NSString *appDir = [baseDir stringByAppendingPathComponent:@"app"];
    NSString *pkgPath = [appDir stringByAppendingPathComponent:@"package.json"];

    BOOL isDir = NO;
    if (![fm fileExistsAtPath:appDir isDirectory:&isDir] || !isDir) {
        return NO;
    }
    if (![fm fileExistsAtPath:pkgPath]) {
        return NO;
    }

    NSData *pkgData = [NSData dataWithContentsOfFile:pkgPath];
    if (pkgData == nil) {
        return NO;
    }
    id parsed = [NSJSONSerialization JSONObjectWithData:pkgData options:0 error:nil];
    if (![parsed isKindOfClass:[NSDictionary class]]) {
        return NO;
    }
    id mainField = ((NSDictionary *)parsed)[@"main"];
    if (![mainField isKindOfClass:[NSString class]] || [(NSString *)mainField length] == 0) {
        return NO;
    }
    NSString *mainRel = (NSString *)mainField;
    while ([mainRel hasPrefix:@"./"]) {
        mainRel = [mainRel substringFromIndex:2];
    }
    if (mainRel.length == 0 || [mainRel hasPrefix:@"/"] || [mainRel containsString:@".."] || [mainRel containsString:@"\\"]) {
        return NO;
    }
    NSString *entryPath = [appDir stringByAppendingPathComponent:mainRel];
    if ([fm fileExistsAtPath:entryPath]) {
        return YES;
    }
    if ([fm fileExistsAtPath:[entryPath stringByAppendingString:@".mjs"]]) {
        return YES;
    }
    return [fm fileExistsAtPath:[entryPath stringByAppendingString:@".js"]];
}

+ (NSDictionary<NSString *, NSString *> *)currentBinaryIdentity {
    NSDictionary *info = [[NSBundle mainBundle] infoDictionary] ?: @{};
    NSDictionary *embeddedCfg = [self embeddedConfigDictionary];

    NSString *binaryVersion = [info[@"CFBundleShortVersionString"] isKindOfClass:[NSString class]]
        ? info[@"CFBundleShortVersionString"]
        : @"0.0.0";
    NSString *targetBuild = [info[@"CFBundleVersion"] isKindOfClass:[NSString class]]
        ? info[@"CFBundleVersion"]
        : @"0";

    NSString *runtimeContract = nil;
    if ([embeddedCfg[@"runtimeContract"] isKindOfClass:[NSString class]] &&
        [(NSString *)embeddedCfg[@"runtimeContract"] length] > 0) {
        runtimeContract = embeddedCfg[@"runtimeContract"];
    } else if ([info[@"CortexOtaRuntimeContract"] isKindOfClass:[NSString class]] &&
               [(NSString *)info[@"CortexOtaRuntimeContract"] length] > 0) {
        runtimeContract = info[@"CortexOtaRuntimeContract"];
    } else {
        runtimeContract = @"unconfigured";
    }

    return @{
        @"binaryVersion": binaryVersion,
        @"targetBuild": targetBuild,
        @"runtimeContract": runtimeContract,
    };
}

+ (NSInteger)configuredMaxLaunchAttempts {
    NSDictionary *embeddedCfg = [self embeddedConfigDictionary];
    id val = embeddedCfg[@"maxLaunchAttempts"];
    if ([val isKindOfClass:[NSNumber class]]) {
        return MAX(1, [(NSNumber *)val integerValue]);
    }
    return 1;
}

+ (void)cleanupPriorBinaryDirectories {
    NSFileManager *fm = [NSFileManager defaultManager];
    NSString *root = [self otaRootPath];
    NSArray<NSString *> *dirs = @[
        [root stringByAppendingPathComponent:kCortexOtaReleasesDirName],
        [root stringByAppendingPathComponent:kCortexOtaStagingDirName],
    ];
    for (NSString *dir in dirs) {
        if ([fm fileExistsAtPath:dir]) {
            NSError *err = nil;
            [fm removeItemAtPath:dir error:&err];
            if (err != nil) {
                NSLog(@"[CortexOta] Failed to clean up %@ after binary upgrade: %@", dir, err);
            }
        }
    }
}

+ (NSMutableDictionary<NSString *, id> *)defaultStateForBinary:(NSDictionary<NSString *, NSString *> *)binary {
    return [@{
        @"schemaVersion": @1,
        @"binary": [binary mutableCopy],
        @"confirmedReleaseId": [NSNull null],
        @"stagedReleaseId": [NSNull null],
        @"stagedRollbackToEmbedded": @NO,
        @"pendingLaunch": [NSNull null],
        @"maxLaunchAttempts": @([self configuredMaxLaunchAttempts]),
        @"lastDirectiveSeq": @0,
        @"failedReleaseIds": [NSMutableArray array],
        @"lastRecovery": [NSNull null],
    } mutableCopy];
}

+ (NSMutableDictionary<NSString *, id> *)loadOrInitStateForBinary:(NSDictionary<NSString *, NSString *> *)binary
                                                          changed:(BOOL *)didChange
                                                   binaryUpgraded:(BOOL *)didUpgrade {
    *didUpgrade = NO;
    NSString *path = [self stateFilePath];
    NSData *data = [NSData dataWithContentsOfFile:path];
    if (data == nil) {
        *didChange = YES;
        return [self defaultStateForBinary:binary];
    }

    NSError *jsonError = nil;
    id parsed = [NSJSONSerialization JSONObjectWithData:data
                                                options:NSJSONReadingMutableContainers
                                                  error:&jsonError];
    if (jsonError != nil || ![parsed isKindOfClass:[NSMutableDictionary class]]) {
        NSLog(@"[CortexOta] Corrupt state.json; resetting to embedded baseline");
        *didChange = YES;
        return [self defaultStateForBinary:binary];
    }

    NSMutableDictionary<NSString *, id> *state = (NSMutableDictionary<NSString *, id> *)parsed;
    id schemaVersion = state[@"schemaVersion"];
    if (![schemaVersion isKindOfClass:[NSNumber class]] || [(NSNumber *)schemaVersion integerValue] != 1) {
        *didChange = YES;
        return [self defaultStateForBinary:binary];
    }

    NSDictionary *storedBinary = [state[@"binary"] isKindOfClass:[NSDictionary class]] ? state[@"binary"] : nil;
    NSString *storedBuild = [storedBinary[@"targetBuild"] isKindOfClass:[NSString class]] ? storedBinary[@"targetBuild"] : nil;
    NSString *storedContract = [storedBinary[@"runtimeContract"] isKindOfClass:[NSString class]] ? storedBinary[@"runtimeContract"] : nil;

    if (![storedBuild isEqualToString:binary[@"targetBuild"]] ||
        ![storedContract isEqualToString:binary[@"runtimeContract"]]) {
        NSLog(@"[CortexOta] Store binary identity changed (%@/%@ -> %@/%@); resetting OTA baseline",
              storedBuild, storedContract, binary[@"targetBuild"], binary[@"runtimeContract"]);
        *didChange = YES;
        *didUpgrade = YES;
        return [self defaultStateForBinary:binary];
    }

    if (![state[@"failedReleaseIds"] isKindOfClass:[NSMutableArray class]]) {
        state[@"failedReleaseIds"] = [NSMutableArray array];
        *didChange = YES;
    }
    if (![state[@"maxLaunchAttempts"] isKindOfClass:[NSNumber class]] ||
        [(NSNumber *)state[@"maxLaunchAttempts"] integerValue] < 1) {
        state[@"maxLaunchAttempts"] = @([self configuredMaxLaunchAttempts]);
        *didChange = YES;
    }
    if (state[@"stagedRollbackToEmbedded"] == nil) {
        state[@"stagedRollbackToEmbedded"] = @NO;
    }

    return state;
}

+ (BOOL)persistState:(NSDictionary<NSString *, id> *)state {
    NSError *jsonError = nil;
    NSData *data = [NSJSONSerialization dataWithJSONObject:state options:0 error:&jsonError];
    if (jsonError != nil || data == nil) {
        NSLog(@"[CortexOta] Failed to serialize state.json: %@", jsonError);
        return NO;
    }

    NSError *writeError = nil;
    BOOL ok = [data writeToFile:[self stateFilePath] options:NSDataWritingAtomic error:&writeError];
    if (!ok) {
        NSLog(@"[CortexOta] Failed to atomically persist state.json: %@", writeError);
    }
    return ok;
}

+ (NSString *)stringOrNil:(id)value {
    if ([value isKindOfClass:[NSString class]] && [(NSString *)value length] > 0) {
        return (NSString *)value;
    }
    return nil;
}

+ (NSString *)selectBaseDir {
    @synchronized (self) {
        NSString *embeddedBaseDir = [[NSBundle mainBundle] resourcePath] ?: @"";
        NSDictionary<NSString *, NSString *> *binary = [self currentBinaryIdentity];

        BOOL stateChanged = NO;
        BOOL binaryUpgraded = NO;
        NSMutableDictionary<NSString *, id> *state =
            [self loadOrInitStateForBinary:binary changed:&stateChanged binaryUpgraded:&binaryUpgraded];
        if (binaryUpgraded) {
            [self cleanupPriorBinaryDirectories];
        }

        NSMutableArray<NSString *> *failedIds = (NSMutableArray<NSString *> *)state[@"failedReleaseIds"];
        NSInteger maxAttempts = MAX(1, [(NSNumber *)state[@"maxLaunchAttempts"] integerValue]);

        NSString *selectedSource = @"embedded";
        NSString *selectedReleaseId = nil;
        NSString *selectedBaseDir = embeddedBaseDir;
        BOOL pendingConfirmation = NO;
        NSInteger launchAttempts = 0;

        BOOL rollbackToEmbedded = [state[@"stagedRollbackToEmbedded"] isKindOfClass:[NSNumber class]] &&
            [(NSNumber *)state[@"stagedRollbackToEmbedded"] boolValue];

        if (rollbackToEmbedded) {
            state[@"stagedRollbackToEmbedded"] = @NO;
            state[@"confirmedReleaseId"] = [NSNull null];
            state[@"stagedReleaseId"] = [NSNull null];
            state[@"pendingLaunch"] = [NSNull null];
            stateChanged = YES;
            NSLog(@"[CortexOta] Applying server-directed rollback to embedded bundle");
        } else {
            id rawPending = state[@"pendingLaunch"];
            if ([rawPending isKindOfClass:[NSDictionary class]]) {
                NSMutableDictionary *pending = [rawPending mutableCopy];
                NSString *pendingId = [self stringOrNil:pending[@"releaseId"]];
                NSInteger attempts = [pending[@"attempts"] isKindOfClass:[NSNumber class]]
                    ? [(NSNumber *)pending[@"attempts"] integerValue]
                    : maxAttempts;

                BOOL pendingValid = pendingId != nil && [self isValidReleaseOnDisk:pendingId];

                if (!pendingValid || attempts >= maxAttempts) {
                    if (pendingId != nil && ![failedIds containsObject:pendingId]) {
                        [failedIds addObject:pendingId];
                    }
                    if ([[self stringOrNil:state[@"stagedReleaseId"]] isEqualToString:pendingId]) {
                        state[@"stagedReleaseId"] = [NSNull null];
                    }
                    state[@"pendingLaunch"] = [NSNull null];

                    NSString *confirmedId = [self stringOrNil:state[@"confirmedReleaseId"]];
                    if (confirmedId != nil && [self isValidReleaseOnDisk:confirmedId]) {
                        selectedSource = @"ota";
                        selectedReleaseId = confirmedId;
                        selectedBaseDir = [self releaseBaseDirForId:confirmedId];
                    } else {
                        state[@"confirmedReleaseId"] = [NSNull null];
                        selectedSource = @"embedded";
                        selectedReleaseId = nil;
                        selectedBaseDir = embeddedBaseDir;
                    }

                    if (pendingId != nil) {
                        state[@"lastRecovery"] = @{
                            @"failedReleaseId": pendingId,
                            @"recoveredTo": selectedSource,
                            @"recoveredReleaseId": selectedReleaseId ?: [NSNull null],
                            @"attempts": @(MAX(1, attempts)),
                            @"recoveredAt": [self isoNowUtc],
                        };
                    }
                    stateChanged = YES;
                    NSLog(@"[CortexOta] Recovered from unconfirmed release %@ (attempts=%ld) -> %@ (%@)",
                          pendingId, (long)attempts, selectedSource, selectedReleaseId ?: @"embedded");
                } else {
                    NSInteger nextAttempt = attempts + 1;
                    pending[@"attempts"] = @(nextAttempt);
                    pending[@"startedAt"] = [self isoNowUtc];
                    state[@"pendingLaunch"] = pending;
                    stateChanged = YES;

                    selectedSource = @"ota";
                    selectedReleaseId = pendingId;
                    selectedBaseDir = [self releaseBaseDirForId:pendingId];
                    pendingConfirmation = YES;
                    launchAttempts = nextAttempt;
                    NSLog(@"[CortexOta] Retrying pending candidate %@ (attempt %ld/%ld)",
                          pendingId, (long)nextAttempt, (long)maxAttempts);
                }
            } else {
                NSString *stagedId = [self stringOrNil:state[@"stagedReleaseId"]];
                NSString *confirmedId = [self stringOrNil:state[@"confirmedReleaseId"]];

                if (stagedId != nil && ![failedIds containsObject:stagedId] && [self isValidReleaseOnDisk:stagedId]) {
                    state[@"pendingLaunch"] = [@{
                        @"releaseId": stagedId,
                        @"attempts": @1,
                        @"startedAt": [self isoNowUtc],
                    } mutableCopy];
                    stateChanged = YES;

                    selectedSource = @"ota";
                    selectedReleaseId = stagedId;
                    selectedBaseDir = [self releaseBaseDirForId:stagedId];
                    pendingConfirmation = YES;
                    launchAttempts = 1;
                    NSLog(@"[CortexOta] Launching staged candidate %@ (attempt 1/%ld)",
                          stagedId, (long)maxAttempts);
                } else {
                    if (stagedId != nil) {
                        state[@"stagedReleaseId"] = [NSNull null];
                        stateChanged = YES;
                    }

                    if (confirmedId != nil && [self isValidReleaseOnDisk:confirmedId]) {
                        selectedSource = @"ota";
                        selectedReleaseId = confirmedId;
                        selectedBaseDir = [self releaseBaseDirForId:confirmedId];
                        NSLog(@"[CortexOta] Launching confirmed release %@", confirmedId);
                    } else {
                        if (confirmedId != nil) {
                            state[@"confirmedReleaseId"] = [NSNull null];
                            stateChanged = YES;
                        }
                        selectedSource = @"embedded";
                        selectedReleaseId = nil;
                        selectedBaseDir = embeddedBaseDir;
                        NSLog(@"[CortexOta] Launching embedded bundle");
                    }
                }
            }
        }

        if (stateChanged) {
            [self persistState:state];
        }

        gLoadedState = state;
        gCurrentBootInfo = @{
            @"source": selectedSource,
            @"releaseId": selectedReleaseId ?: [NSNull null],
            @"bundlePath": [selectedBaseDir stringByAppendingPathComponent:@"app"],
            @"binaryVersion": binary[@"binaryVersion"],
            @"targetBuild": binary[@"targetBuild"],
            @"runtimeContract": binary[@"runtimeContract"],
            @"pendingConfirmation": @(pendingConfirmation),
            @"launchAttempts": @(launchAttempts),
            @"lastRecovery": state[@"lastRecovery"] ?: [NSNull null],
        };

        return selectedBaseDir;
    }
}

+ (NSString *)getBootInfoJson {
    @synchronized (self) {
        if (gCurrentBootInfo == nil) {
            return @"{}";
        }
        NSData *data = [NSJSONSerialization dataWithJSONObject:gCurrentBootInfo options:0 error:nil];
        if (data == nil) {
            return @"{}";
        }
        return [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding] ?: @"{}";
    }
}

+ (BOOL)markReady {
    @synchronized (self) {
        if (gLoadedState == nil || gCurrentBootInfo == nil) {
            return NO;
        }

        NSString *source = gCurrentBootInfo[@"source"];
        NSString *currentReleaseId = [self stringOrNil:gCurrentBootInfo[@"releaseId"]];
        id rawPending = gLoadedState[@"pendingLaunch"];

        if ([source isEqualToString:@"ota"] &&
            currentReleaseId != nil &&
            [rawPending isKindOfClass:[NSDictionary class]]) {
            NSString *pendingId = [self stringOrNil:((NSDictionary *)rawPending)[@"releaseId"]];
            if ([pendingId isEqualToString:currentReleaseId]) {
                gLoadedState[@"confirmedReleaseId"] = currentReleaseId;
                if ([[self stringOrNil:gLoadedState[@"stagedReleaseId"]] isEqualToString:currentReleaseId]) {
                    gLoadedState[@"stagedReleaseId"] = [NSNull null];
                }
                gLoadedState[@"pendingLaunch"] = [NSNull null];

                BOOL saved = [self persistState:gLoadedState];
                if (!saved) {
                    return NO;
                }

                NSMutableDictionary *updated = [gCurrentBootInfo mutableCopy];
                updated[@"pendingConfirmation"] = @NO;
                gCurrentBootInfo = [updated copy];
                NSLog(@"[CortexOta] Confirmed release %@ as ready", currentReleaseId);
                return YES;
            }
        }

        return YES;
    }
}

+ (NSString *)readStateJson {
    @synchronized (self) {
        NSString *raw = [NSString stringWithContentsOfFile:[self stateFilePath]
                                                  encoding:NSUTF8StringEncoding
                                                     error:nil];
        return raw ?: @"";
    }
}

+ (BOOL)writeStateJsonAtomic:(NSString *)json {
    @synchronized (self) {
        NSData *data = [json dataUsingEncoding:NSUTF8StringEncoding];
        if (data == nil) {
            return NO;
        }
        id parsed = [NSJSONSerialization JSONObjectWithData:data
                                                    options:NSJSONReadingMutableContainers
                                                      error:nil];
        if (![parsed isKindOfClass:[NSMutableDictionary class]]) {
            return NO;
        }
        NSError *writeError = nil;
        BOOL ok = [data writeToFile:[self stateFilePath] options:NSDataWritingAtomic error:&writeError];
        if (ok) {
            gLoadedState = (NSMutableDictionary<NSString *, id> *)parsed;
        } else {
            NSLog(@"[CortexOta] Failed to write state.json atomically: %@", writeError);
        }
        return ok;
    }
}

+ (NSString *)inspectDirectoryJson:(NSString *)dirPath {
    NSFileManager *fm = [NSFileManager defaultManager];
    NSMutableArray<NSDictionary<NSString *, id> *> *entries = [NSMutableArray array];

    BOOL isDir = NO;
    if (![fm fileExistsAtPath:dirPath isDirectory:&isDir] || !isDir) {
        return @"{\"files\":[]}";
    }

    NSDirectoryEnumerator<NSString *> *enumerator = [fm enumeratorAtPath:dirPath];
    NSString *relPath = nil;
    while ((relPath = [enumerator nextObject]) != nil) {
        NSString *fullPath = [dirPath stringByAppendingPathComponent:relPath];
        NSDictionary<NSFileAttributeKey, id> *attrs = [fm attributesOfItemAtPath:fullPath error:nil];
        if (attrs == nil) {
            continue;
        }
        NSString *fileType = attrs[NSFileType];
        if ([fileType isEqualToString:NSFileTypeSymbolicLink]) {
            [entries addObject:@{
                @"path": relPath,
                @"size": @0,
                @"isSymlink": @YES,
            }];
            [enumerator skipDescendants];
        } else if ([fileType isEqualToString:NSFileTypeRegular]) {
            NSNumber *size = attrs[NSFileSize] ?: @0;
            [entries addObject:@{
                @"path": relPath,
                @"size": size,
                @"isSymlink": @NO,
            }];
        }
    }

    NSData *data = [NSJSONSerialization dataWithJSONObject:@{ @"files": entries } options:0 error:nil];
    return data ? ([[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding] ?: @"{\"files\":[]}") : @"{\"files\":[]}";
}

+ (BOOL)copyFile:(NSString *)srcPath to:(NSString *)dstPath {
    if (srcPath.length == 0 || dstPath.length == 0) {
        return NO;
    }
    NSFileManager *fm = [NSFileManager defaultManager];
    NSDictionary<NSFileAttributeKey, id> *attrs = [fm attributesOfItemAtPath:srcPath error:nil];
    if (attrs == nil || ![attrs[NSFileType] isEqualToString:NSFileTypeRegular]) {
        return NO;
    }
    NSString *parent = [dstPath stringByDeletingLastPathComponent];
    if (parent.length > 0) {
        NSError *dirErr = nil;
        if (![fm createDirectoryAtPath:parent
           withIntermediateDirectories:YES
                            attributes:nil
                                 error:&dirErr]) {
            NSLog(@"[CortexOta] Failed to create parent directory for copy %@: %@", dstPath, dirErr);
            return NO;
        }
    }
    if ([fm fileExistsAtPath:dstPath]) {
        NSError *rmErr = nil;
        if (![fm removeItemAtPath:dstPath error:&rmErr]) {
            NSLog(@"[CortexOta] Failed to remove existing copy target %@: %@", dstPath, rmErr);
            return NO;
        }
    }
    NSError *cpErr = nil;
    BOOL ok = [fm copyItemAtPath:srcPath toPath:dstPath error:&cpErr];
    if (!ok) {
        NSLog(@"[CortexOta] Failed to copy file %@ -> %@: %@", srcPath, dstPath, cpErr);
    }
    return ok;
}

+ (BOOL)moveDirectoryAtomic:(NSString *)srcPath to:(NSString *)dstPath {
    NSFileManager *fm = [NSFileManager defaultManager];
    NSString *parent = [dstPath stringByDeletingLastPathComponent];
    [fm createDirectoryAtPath:parent withIntermediateDirectories:YES attributes:nil error:nil];

    if ([fm fileExistsAtPath:dstPath]) {
        NSError *rmErr = nil;
        [fm removeItemAtPath:dstPath error:&rmErr];
        if (rmErr != nil) {
            NSLog(@"[CortexOta] Failed to clear existing destination %@: %@", dstPath, rmErr);
            return NO;
        }
    }

    NSError *mvErr = nil;
    BOOL moved = [fm moveItemAtPath:srcPath toPath:dstPath error:&mvErr];
    if (!moved) {
        NSLog(@"[CortexOta] Failed to move %@ -> %@: %@", srcPath, dstPath, mvErr);
    }
    return moved;
}

+ (BOOL)removePath:(NSString *)path {
    NSFileManager *fm = [NSFileManager defaultManager];
    if (![fm fileExistsAtPath:path]) {
        return YES;
    }
    NSError *err = nil;
    return [fm removeItemAtPath:path error:&err];
}

+ (NSString *)listDirectoriesJson:(NSString *)dirPath {
    NSFileManager *fm = [NSFileManager defaultManager];
    NSMutableArray<NSString *> *names = [NSMutableArray array];
    NSArray<NSString *> *items = [fm contentsOfDirectoryAtPath:dirPath error:nil];
    for (NSString *name in items) {
        NSString *full = [dirPath stringByAppendingPathComponent:name];
        BOOL isDir = NO;
        if ([fm fileExistsAtPath:full isDirectory:&isDir] && isDir) {
            [names addObject:name];
        }
    }
    NSData *data = [NSJSONSerialization dataWithJSONObject:names options:0 error:nil];
    return data ? ([[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding] ?: @"[]") : @"[]";
}

@end
