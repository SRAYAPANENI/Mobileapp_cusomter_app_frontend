Pod::Spec.new do |s|
  s.name           = 'DodorezLiveActivity'
  s.version        = '1.0.0'
  s.summary        = 'Dodorez lock-screen cards (Live Activities): keys for the server, start and end.'
  s.description    = 'The app side of docs/NOTIFICATIONS_DESIGN.md; the cards are drawn by targets/widget.'
  s.author         = 'Dodorez'
  s.homepage       = 'https://dodorez.com'
  s.license        = { :type => 'Proprietary' }
  s.platforms      = { :ios => '15.1' }
  s.source         = { git: '' }
  s.static_framework = true
  s.swift_version  = '5.9'

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'ActivityKit'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = '**/*.{h,m,swift}'
end
