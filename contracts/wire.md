# 联调接口
`npm run lab` 在两个回环地址端口运行独立桩网关和运营商。仅模拟数字记录。
## 桩网关
默认 TCP 9071。按 UTF-8 换行切分 JSON。发请求可在同一连接等待回复，或重新连接查询。请求形如 `[2,"M-48","OfferLimit",{"gun":"OLD1","plug":"P-A","session":"S-A","watts":2400,"until":"2026-11-26T08:30:00Z"}]`。结果为 `[3,"M-48",{...}]`。每个桩的状态可用 `QueryGun` 按 `gun` 获取，包含当前插枪代、实际会话、表计代、实际限制和最后被记录的指令。指令键是请求 ID，同键异载荷拒绝。 `Open` 需携带 gun、plug 和新 session。 `Stop` 需携带 gun、plug 和 session。实效必须由设备会话证明。拔枪、新插入以及电表读数由桩侧提供，联调控制使用 `Feed` 携带同样的设备字段。一只枪重新插入后不能用先前的 plug 发送任何变更。 `Since` 携带非负整数 offset，返回序列号更大的事实。由于现场存量网关在确认前可能失联，联调的 `PingDrop` 可切断本连接，且 `Open`、`OfferLimit`、`Stop` 可用请求字段 `dropAfter: true` 模拟已记录但丢回包。只能查询自己发出的指令。重连后查询基准为 `QueryGun` 或 `Since` 的设备结果。新桩还接收同一会话的 `InstallProfile`，参数为 gun、plug、session 以及按开始时间排列、互不重叠的 `segments`，每一段含 from、to、watts。安装替换这只枪后续的整套时段约束，`QueryGun` 中的 profile 为已安装值。旧桩拒绝此命令。联调返回的是对端事实，车辆承诺不由对端出具。
## 运营商
默认 HTTP 9072。 `GET /pools` 返回供电限值发布记录。覆盖同一地点和时段的多笔发布，以后来送达资料的发布顺序为准，现有命令和实际会话仍需分别核查。合成配电值班可向 `POST /lab/pools` 投递一份相同形状的限值发布。 `GET /authorizations/{token}` 返回漫游权利及真实地点限制，查不到时为 404。 `GET /tariffs` 返回价格账本和精度口径。 `POST /statements/{seller}/{ref}` 提交账项，JSON 含 `vehicle`、`currency`、`minor`、`kind`，订正带 `parent`。返回 201 表示受理。同一键的不同业务内容收到 409，GET 同一路径可查结果。 `X-Lab-Drop: 1` 模拟对端受理后掉线。结算方不代园区判断送电量、确定付款归属或计算补退差异。

`GET /roaming-invoices/WH-01` 提供运营商对账 CSV，字段为 issuer、payer、vehicle、site、gun、session、currency、minor 和 claimedAt。一项账务身份须与独立桩数据和运营商授权同时相符。对账按同一出票方、付款方、真实会话和币种核验。对于实际差额，运营商以已经收到的有效账单和更正为准。

桩侧时段功率以正数充电、负数送回电网。NEW2 和 NEW3 支持双向功率，OLD1 及 SOUTH1 仅可充电。配电台的双向支援清单使用 `GET /grid/requests`。 `POST /grid/offers/{ref}` 接收含 signal 和 frames 的支援申报。frames 每项有 frame、from、to、wattHours。受理后配电台可以逐时段接受，联调投递使用 `POST /grid/offers/{ref}/receipt`，提交 ack、acceptedFrom、acceptedTo、acceptedWh。 `GET /grid/offers/{ref}` 查询初报与各次接受，收到申报与接下段承诺分别有凭据。配电台来件不计算车辆仍可供多少电。
