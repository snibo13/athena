export interface Template {
  id: string;
  name: string;
  description: string;
  content: string;
}

export const TEMPLATES: Template[] = [
  {
    id: 'empty',
    name: 'Empty Model',
    description: 'Blank canvas — define your own parts, interfaces, and requirements.',
    content: `// New model — System Markdown

# part MyPart
value: Real = 0

`,
  },

  {
    id: 'ev-powertrain',
    name: 'EV Powertrain',
    description: 'Battery, CPU, motor controller, and motor connected via typed interfaces.',
    content: `// EV Powertrain — System Markdown
sim.file: ./EVPowertrain.sim.rs

# interface PowerPort
in voltage: Real
in current: Real

# interface ControlPort
in throttle: Real

# interface DrivePort
out torque: Real
out rpm: Real

# part Battery
voltage: Real = 400
capacity: Real = 100
stateOfCharge: Real = 1.0
provides: PowerPort

# part CPU
clockSpeed: Real = 1000
provides: ControlPort

# part MotorController
maxCurrent: Real = 200
efficiency: Real = 0.95
requires: PowerPort
requires: ControlPort as controlIn
provides: DrivePort

# part Motor
peakTorque: Real = 250
efficiency: Real = 0.92
requires: DrivePort

# requirement BatteryLife
doc: Battery must retain > 20% charge after sustained operation
subject: Battery

# system EVPowertrain
Battery.powerPort -> MotorController.powerPort
CPU.controlPort -> MotorController.controlIn
MotorController.drivePort -> Motor.drivePort
`,
  },

  {
    id: 'drone',
    name: 'UAV Drone',
    description: 'Flight controller, four motors, battery, and GPS — simple quadrotor.',
    content: `// UAV Drone — System Markdown

# interface PowerBus
in voltage: Real
in current: Real

# interface PWMSignal
in dutyCycle: Real

# interface NavData
out latitude: Real
out longitude: Real
out altitude: Real

# part Battery
capacity: Real = 22000
voltage: Real = 22.2
stateOfCharge: Real = 1.0
provides: PowerBus

# part FlightController
clockSpeed: Real = 168
requires: PowerBus
requires: NavData
provides: PWMSignal

# part GPS
provides: NavData
requires: PowerBus
accuracy: Real = 2.5

# part Motor
rpm: Real = 0
efficiency: Real = 0.87
requires: PowerBus
requires: PWMSignal

# requirement FlightTime
doc: Drone must operate for at least 20 minutes on a full charge
subject: Battery

# requirement GPSAccuracy
doc: GPS must maintain position accuracy within 5 metres
subject: GPS

# system QuadRotor
Battery.powerBus -> FlightController.powerBus
Battery.powerBus -> GPS.powerBus
Battery.powerBus -> Motor.powerBus
GPS.navData -> FlightController.navData
FlightController.pWMSignal -> Motor.pWMSignal
`,
  },

  {
    id: 'spacecraft',
    name: 'Spacecraft Bus',
    description: 'Power, comms, ADCS, payload, and OBC — classical satellite bus architecture.',
    content: `// Spacecraft Bus — System Markdown

# interface PowerLine
in voltage: Real
in current: Real

# interface DataBus
in bandwidth: Real
out packets: Integer

# part SolarArray
area: Real = 4.0
efficiency: Real = 0.28
power: Real = 0
provides: PowerLine

# part Battery
capacity: Real = 120
stateOfCharge: Real = 1.0
requires: PowerLine
provides: PowerLine as battOut

# part OBC
clockSpeed: Real = 400
requires: PowerLine
provides: DataBus

# part ADCS
pointingError: Real = 0.05
requires: PowerLine
requires: DataBus

# part Comms
dataRate: Real = 100
requires: PowerLine
requires: DataBus

# part Payload
requires: PowerLine
requires: DataBus
operatingTemp: Real = 20

# requirement PowerBudget
doc: Battery state of charge must remain above 20% at eclipse exit
subject: Battery

# requirement PointingAccuracy
doc: ADCS must maintain pointing error below 0.1 degrees
subject: ADCS

# system SpacecraftBus
SolarArray.powerLine -> Battery.powerLine
Battery.battOut -> OBC.powerLine
Battery.battOut -> ADCS.powerLine
Battery.battOut -> Comms.powerLine
Battery.battOut -> Payload.powerLine
OBC.dataBus -> ADCS.dataBus
OBC.dataBus -> Comms.dataBus
OBC.dataBus -> Payload.dataBus
`,
  },
];
