Pod::Spec.new do |s|
  s.name = 'MamiPowerIos'
  s.version = '1.0.0'
  s.summary = "Mami's native iOS side: GPS journal, jump detector, battery, notifications."
  s.license = 'UNLICENSED'
  s.homepage = 'https://github.com/Astro-o7/Claude-Code'
  s.author = 'Mami'
  s.source = { :git => 'https://github.com/Astro-o7/Claude-Code.git', :tag => s.version.to_s }
  s.source_files = 'ios/Sources/**/*.swift'
  s.ios.deployment_target = '15.0'
  s.frameworks = 'CoreLocation', 'CoreMotion', 'UserNotifications', 'UIKit'
  s.dependency 'Capacitor'
  s.swift_version = '5.1'
end
