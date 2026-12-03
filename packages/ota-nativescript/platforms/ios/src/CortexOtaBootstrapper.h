#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

@interface CortexOtaBootstrapper : NSObject

+ (NSString *)selectBaseDir;
+ (NSString *)getBootInfoJson;
+ (BOOL)markReady;
+ (NSString *)otaRootPath;

@end

NS_ASSUME_NONNULL_END
