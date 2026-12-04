#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

@interface CortexOtaBootstrapper : NSObject

+ (NSString *)selectBaseDir;
+ (NSString *)getBootInfoJson;
+ (BOOL)markReady;
+ (NSString *)otaRootPath;
+ (NSString *)embeddedAppPath;
+ (NSString *)getEmbeddedConfigJson;
+ (NSString *)readStateJson;
+ (BOOL)writeStateJsonAtomic:(NSString *)json;
+ (NSString *)inspectDirectoryJson:(NSString *)dirPath;
+ (BOOL)copyFile:(NSString *)srcPath to:(NSString *)dstPath;
+ (BOOL)moveDirectoryAtomic:(NSString *)srcPath to:(NSString *)dstPath;
+ (BOOL)removePath:(NSString *)path;
+ (NSString *)listDirectoriesJson:(NSString *)dirPath;

@end

NS_ASSUME_NONNULL_END
